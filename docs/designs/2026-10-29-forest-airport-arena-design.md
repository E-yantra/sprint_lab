# physical-ai-sim-lab: Forest Airport arena, one 10 × 10 ft arena for the car, the arm and the drone

Date: 2026-10-29
Status: approved 2026-10-29
Builds on:
- the [Part 1 spec](2026-10-13-part1-browser-sim-design.md): the simulator, exercise files and pads this extends;
- the layout mockups agreed in brainstorming (v4 layout, v5 tiles + tape, v6 curve tiles), kept under `bodha-labs/gia-arena-model/.superpowers/brainstorm/`. **Where a mockup and this document differ, this document wins** (the road radii below changed by 2 cm after v6).

## Purpose

One arena that teaches several robotics themes, built twice from the same numbers: once on the floor from black foam tiles and coloured tape, and once as a scene in the sim lab. Students test in the browser and then run the same code on the real arena.

The arena tells a story loosely based on the Gelephu International Airport in Bhutan (BIG's 2024–25 design): a bag's journey from the kerb to the aircraft, where each step is a job airports are starting to automate.

1. **Niti-Vahan (self-driving car) as a taxi:** follows its lane on the landside road, stops at the zebra crossing, drops off at the kerb, parks in a marked bay.
2. **SO-101 arm in the baggage hall:** picks bags off the carousel and loads them into the car waiting in the baggage bay.
3. **Niti-Vahan as a baggage truck:** drives the airside service road and stops at the right aircraft stand.
4. **Inspection drone:** takes off from its pad on the apron and inspects the runway, the stands and the pier roof. For now the sim uses the open-source Crazyflie 2 model (see Decisions).

Students learn in two stages. **This spec covers stage 1:** driving each robot by hand with the keyboard and the on-screen or physical pad. **Stage 2, later:** writing code that runs the robots autonomously. Stage 1 must not block stage 2, so name actuators and sensors clearly enough for later code to use them.

Only one theme runs at a time for now. The arena is laid out so that later the arm and the car can work together at the baggage bay.

**The design is our own.** It is a simplified, robot-scale diorama that follows the airport's general arrangement (runway, apron, stepped terminal with a central forest strip, plaza, road). BIG's renders and drawings, downloaded to `bodha-labs/gia-arena-model/images/`, are reference only. They are not traced, and none of them ship in the repo, the floor texture or the guide.

## Success criteria

1. **One geometry source.** Every marking, marker and prop position exists in exactly one place in the repo. The sim floor texture, the sim props and the tape guide are all generated from it. Changing a number there and regenerating updates all three.
2. **The sim arena matches the floor.** Every tape line in the sim floor texture lies within 2 mm of its position in the guide.
3. **The sim lab opens the arena with each robot:**
   - The car can be driven round a full lap in both lanes with its body staying inside the yellow edges.
   - The arm can move a 3 cm bag from the carousel position into the cargo tray of a car parked in the baggage bay.
   - The drone can take off from its pad by hand control, hover over each stand and land back on the pad.
4. **The overhead camera** in the sim sees all four corner ArUco markers in one frame.
5. **The tape guide is buildable on its own.** A person with the 25 tiles, the tape, the printed markers and the guide (and nothing else) can lay out the arena. Every piece of tape on every tile has a colour, a width, start and end positions in millimetres from a stated reference corner, and a length.
6. **Tape totals:** the guide gives the total tape needed per colour and width, plus a waste allowance.
7. **Tests:** all existing tests stay green, and new tests cover the geometry → texture and geometry → guide generation, plus a scene-load test for each robot.

## Goals, non-goals, anti-goals

**Goals:** the shared arena scene in the sim lab; a Niti-Vahan model for MuJoCo (none exists today), built from the real car's size; the Crazyflie 2 drone set up for this arena; hand driving of all three robots; the tile-by-tile tape guide; a parts list for the props, markers and mounts.

**Non-goals (this spec):**
- Pacbot, Hola, wall following and line following. They were in early drafts and were dropped by the user.
- Autonomous control by student code (stage 2), including getting camera images into Python or ROS.
- Lesson content: exercise tasks, graders and pass criteria. The exercises here are sandboxes to drive each robot in the arena. Real lessons come later on top of them.
- Fabrication drawings for the 3D props. This spec gives only their size and position.
- ROS 2 / MQTT bridges for the new car, and calibration against the real robots.

**Anti-goals (failure even if it "works"):**
- The sim and the floor drifting apart because a number was typed twice.
- Any road curve outside the four curve tiles.
- Any precision marker (ArUco, drone pad, arm plate) crossing a tile seam.
- Shipping or tracing BIG's images.
- A floor texture so large it pushes scenes over the browser memory limit (see `sim-wasm-heap` lessons from the Hola work: allocate lazily, free on exercise switch).

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Robots | Niti-Vahan, SO-101 and a drone only | The user's choice. |
| Isolation | All new: a new theme, arena, robots, scenes and exercises. **No existing theme, exercise or robot file changes.** Shared app code changes only to add a car controller, purely additively; existing exercises keep exactly the same controls and behaviour. | The user's choice (2026-10-29). |
| Car model source | **The user supplies the Niti-Vahan model, with its Ackermann steering.** The sizes below are what it is checked against. | The user's choice. |
| Control | Stage 1 (this spec): hand driving by keyboard and pad. Stage 2 (later): autonomous code | The user's choice. |
| Car size | The real car: 17 cm long, 13 cm wide, 17 cm tall, 4 cm wheels | The user's numbers. These replace the CoppeliaSim grader's 16.5 × 17.9 cm footprint. A 13 cm car leaves about 3 cm each side in the 19.2 cm clear lane. |
| Drone model | **Bitcraze Crazyflie 2** from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/main/bitcraze_crazyflie_2), MIT license. Our copy replaces its single thrust plus three moment actuators with **four motor thrusters** (the Khojo layout), so the existing `quad` pad flies it with no code change. The change is recorded in `PROVENANCE.md`. | The user asked for an open-source drone for now. It is about the size of the real Swift Pico (27 g). Khojo's official model is 5× real size, and real Swift Pico mass and thrust numbers aren't available. Swapping in a real Swift Pico model later is a separate change. |
| Arena | 10 × 10 ft, 5 × 5 black interlocking EVA foam tiles of 2 × 2 ft (nominal 61 cm) | The user's choice. Candidate product: Meister X-Thick 1.5" EVA, 25 tiles, black. |
| Markings | Coloured tape on the black tiles; no printed mat | The user's choice. The black tile is the road surface. |
| Curves | All road curves inside four corner **curve tiles**, all straight tape elsewhere | The user's choice. The four curve tiles are identical up to rotation. |
| Corner markers | Four unique ArUco markers, one per arena corner | The user's choice. |
| Outputs | Sim scene **and** a tile-by-tile tape guide | The user's choice. |
| Layout | v4 layout: road loop round the terminal, airside at the top, landside at the bottom | The user approved v4 ("this looks right"). |
| Road size | Lanes 21 cm centre to centre; curve radii 14 / 35 / 56 cm (inner edge / divider / outer edge) | My call. It fits each curve inside one tile and keeps Niti-Vahan's 21 cm lanes. The inner edge radius of 14 cm is tighter than Niti-Vahan's own track (~20 cm); its 12 cm turning radius allows it. |
| Road markings | Solid yellow edges, dashed white divider | My call, following Niti-Vahan's own track (`learnings/image_processing/lane_detection.md`). |
| Tape at seams | **Cut at every seam**, so each tile carries only its own pieces | My call. The arena packs up and goes back together, and a damaged tile can be re-taped alone. |
| Reference for measurements | The tile's seams, not the arena's outer edge | My call. Real 2 ft tiles are a few mm off nominal, and the outer edge may be puzzle teeth or border strips. |
| Car role | One car plays both taxi and baggage truck | My call, to keep the story to three robots. |
| Traffic | Drive on the left (as in India and Bhutan); the loop runs clockwise in the outer lane | My call. |
| Exercises | Three single-robot sandboxes; no combined scene yet | My call. The user said one theme at a time, and today's manifest has one pad per exercise. One robot per scene also keeps memory low. |
| Tape widths | 12 / 24 / 48 mm by default, but set as parameters in the geometry source | My call. If the tape bought is a different width, change the parameter and regenerate. |
| Physical trial | The plan ends with the generated guide. Laying one straight tile and one curve tile from it, and the tape-adhesion test, are done by the user. | My call. |
| Aircraft | Stands marked in tape. Aircraft are optional props at 1:100 | My call. At the ground robots' scale (~1:25), one airliner would be 1.5 m long. |
| Floor | Recommend testing tape adhesion on one tile, and putting the arm on a rigid plate | My call. 1.5" EVA is soft and usually textured. |

## Coordinate system

- **Arena frame (used in the guide and the geometry source):** origin at the arena's top-left corner with the airside (runway) at the top. x runs right, y runs down, both in centimetres (the source may store mm). The arena spans 0–305 in both axes.
- **Tiles:** columns **A–E** left to right, rows **1–5** top to bottom. Tile B3 spans x 61–122, y 122–183. Nominal tile size is 61 cm. Seams are at 61, 122, 183 and 244.
- **Tile-local frame (used on each tile page):** origin at the tile's top-left corner as seen with the airside up, in mm.
- **MuJoCo frame:** z up, origin at the arena centre, metres. `x_mj = (x − 152.5) / 100` and `y_mj = (152.5 − y) / 100`. The airside is +y.
- **Tape positions are tape centrelines** unless stated otherwise.

## The layout

Widths: **Y24** = yellow 24 mm, **Y12** = yellow 12 mm, **W12 / W48** = white 12 / 48 mm, **B12** = blue 12 mm, **G12** = green 12 mm, **O12** = orange 12 mm, **R24** = red 24 mm. "Prop" means a 3D object, not tape.

### Airside (row 1)
- **Corner ArUco markers:** DICT_4X4_50, IDs **0** (tile A1, top-left), **1** (E1, top-right), **2** (E5, bottom-right) and **3** (A5, bottom-left).
  - Each is a 12 × 12 cm white square carrying a 9 × 9 cm black marker (6 × 6 cells of 1.5 cm).
  - The white square's outer corner is 2 cm from both arena edges: x 2–14 or 291–303, y 2–14 or 291–303.
  - These are printed and stuck down, not taped.
- **Runway:** W12 rectangle x 20–285, y 3–16.
  - Dashed W12 centreline at y 9.5 from x 36 to 269 (80 mm dash, 60 mm gap).
  - Threshold bars: four per end, each 80 × 12 mm, centred at y 5, 8, 11 and 14. Left end x 23–31, right end x 274–282.
- **Taxiway:** Y12 at y 21, from x 20 to 240.
- **Aircraft stands 1–4** at x 50, 105, 160 and 215:
  - Y12 lead-in line from y 21 to y 55.
  - Y24 stop bar 16 cm long, centred on (x, 55).
  - Stand numbers are printed stickers near (x + 3, 32).
- **Drone pad (tile E1):** R24 regular octagon with a 14 cm circumradius, centred at (268, 38) and rotated 22.5° so it has flat top and bottom sides. Inside it, a W24 "H" 14 cm tall and 12 cm wide.
- **Tower (prop):** 10 × 10 cm footprint at x 22–32, y 32–42, about 30 cm tall.

### Road loop
- **Curve tiles:** A2, E2, E5 and A5. Each curve is a quarter circle centred on the tile's inner corner:
  - A2 is centred at (61, 122), E2 at (244, 122), E5 at (244, 244) and A5 at (61, 244).
  - Radii: **14** (inner edge, Y24), **35** (divider, W12 dashed) and **56** (outer edge, Y24).
- **Straights** (tape centrelines, given as inner edge / divider / outer edge):

| Straight | Position | Runs |
|---|---|---|
| Top | y = 108 / 87 / 66 | x 61–244 |
| Bottom | y = 258 / 279 / 300 | x 61–244 |
| Left | x = 47 / 26 / 5 | y 122–244 |
| Right | x = 258 / 279 / 300 | y 122–244 |

- **Lap length:** about 8.3 m along the divider (2 × 183 + 2 × 122 + 2π × 35).
- **Divider dashes:** 60 mm dash, 50 mm gap. The pattern restarts at each tile seam, so every tile is self-contained.
- **Airside stop lines:** W48 across the outer lane of the top straight, from y 67.5 to 85.5, centred at x 105 and x 215 (stands 2 and 4).
- **Baggage bay:** dashed W12 rectangle in the inner lane of the top straight, x 78–106, y 88.5–106.5.
- **Zebra crossing:** four W48 bars across both lanes of the bottom straight, y 260–298, centred at x 142.4, 150, 157.6 and 165.2 (tile C5).
- **Kerb drop-offs:** dashed W12 rectangles in the inner lane of the bottom straight, y 260.5–277.5.
  - Taxi: x 80–116.
  - Bus: x 188–224.
- **Parking:** two bays of 22 × 36 cm, W12, open towards the road. Outline: from (66, 256) up to (66, 218), across to (110, 218), down to (110, 256); divider line from (88, 218) to (88, 256).
  - Each bay has an **upright ArUco plate** at its head, as in Niti-Vahan Task 2C: DICT_4X4_50 IDs **4** (left bay) and **5** (right bay).
  - Each marker is 9.6 cm square with its centre 11 cm above the floor, facing the road.
- **Signs (props):** School (by the zebra crossing), Speed 40 (left side), Hospital (right side) and Parking (by the bays). These are Niti-Vahan's four sign classes. Size and exact position are left to the builder; the signs stand inside the loop, clear of the road.

### Inside the loop
- **Terminal outline:** B12 polygon through (56,116), (249,116), (249,152), (232,152), (232,176), (210,176), (210,198), (95,198), (95,176), (73,176), (73,152), (56,152). Its top corners sit about 8 cm from the curve centres, well clear of the 14 cm inner-edge arcs.
- **Forest strip:** G12 rectangle x 142–163, y 116–198, with four G12 diagonal hatch lines from (142, y + 16) to (163, y) for y = 116, 138, 160 and 182. Optional tree props go on top.
- **Pier roof (prop):** footprint x 166–247, y 118–134.
  - A row of 45° pitched-roof modules, 8–25 cm tall, tallest in the middle; see the v3 side view for the profile.
  - It's something for the drone to inspect, and it must not stand over the road.
- **SO-101:**
  - B12 square marks a rigid mounting plate, x 84–100, y 124–140.
  - The pan axis is at **(92, 132)** and the arm faces −y (towards the baggage bay). The pan axis sits 3.88 cm from the base origin; the builder resolves this in the model placement.
  - Reach is 44 cm and the pan range is ±110°. The car's centre in the bay at (92, 97.5) is 34.5 cm away, straight ahead.
- **Carousel (prop):** oval 28 × 10 cm, at most 3 cm tall, centred at (116, 126). The whole oval is within reach and within the pan range: its centre is 24.7 cm away at 76° from straight ahead, and its far end is 38.5 cm away at 81°. Bags are 3 cm cubes.
- **Check-in counters (props):** three 9 × 4 cm blocks at y 186–190, x 168, 180 and 192.
- **Plaza:** O12 rectangle x 122–232, y 206–256, filled with an O12 diamond lattice of 45° lines spaced 22 cm apart, clipped to the rectangle.

## Sim scene

- **Placement in the repo:** a new theme, following the existing patterns.
  - Exercises go under `public/exercises/forest-airport/` with a `theme.yaml`.
  - Shared assets go under `public/robots/forest-airport/`: `arena.xml`, the generated floor texture, prop meshes, `files.json` and `PROVENANCE.md`.
  - Each exercise mounts the arena and its robot through front matter, the way Khojo mounts `arena.xml`.
- **Floor:**
  - One plane, 305 × 305 cm, with the generated tape texture on black.
  - The texture stays at **2048 × 2048 or smaller**. At that size, 12 mm tape is about 8 px wide, which should be enough for the car's camera. Check the car's view before going bigger.
  - Tile seams are not modelled; the sim floor is flat.
- **Props:** simple collision shapes (boxes and prisms) at the positions above. Props that stand clear of all robot paths can be visual only.
- **Overhead camera:** centred above the arena, about 3 m up, with a field of view that sees all four corner markers (fovy about 56°).
- **SO-101:** the existing `public/robots/so101/` model, placed as above on a plate of the stated footprint.
- **Drone:** our four-motor copy of the Menagerie Crazyflie 2, placed on the pad and flown with the existing `quad` pad.
  - Motor sites go at the four rotor positions.
  - Each motor's thrust range must allow a smooth hover with headroom (hover is about 0.066 N per motor at 27 g).
  - Existing Khojo exercises are untouched.
- **Niti-Vahan:** the user supplies the model, with its Ackermann steering. It is placed in `public/robots/niti-vahan/` and checked against the sizes below. Anything it lacks (the cargo tray, the camera) is added in our own wrapper file, not by editing the supplied file.
  - A new `car` pad kind drives it: throttle on W/S or ↑/↓ while held, steering on A/D or ←/→, and Space stops.
  - It is added alongside the existing pad kinds; no other exercise changes.

| Spec | Value | Source |
|---|---|---|
| Overall size | 17 cm long × 13 cm wide × 17 cm tall | the user (real car) |
| Wheel diameter | 4 cm | the user (real car) |
| Wheelbase | 12.0 cm | Niti-Vahan theme repo (task 1A README) |
| Track (wheel centre to centre) | 11.0 cm | theme repo; fits within the 13 cm width |
| Kingpin to wheel | 2.75 cm | theme repo |
| Steering limit | ±45° | theme repo (Task 2A/2C) |
| Camera | 17.6 cm high, 4.7 cm ahead of the body centre, pitched 30° down, 95° horizontal field of view | theme repo (`task2c.py`); shown as an inset view only, for now |
| Mass, top speed | not known; the builder picks plausible values (a few hundred grams, about 0.3–0.5 m/s) and records them as estimates | — |
| Cargo tray | On top, about 17 cm above the floor; holds at least one 3 cm cube. The arm reaches it: 34.5 cm across and about 11 cm above the pan axis, so about 36 cm away, inside the 44 cm reach. | derived |

  Controls are throttle and steering.
- **Exercises:** three sandboxes, one each for the car, the arm and the drone.
  - Each loads only its own robot, at its home position: car in the bottom straight's outer lane, drone on its pad, arm at its plate.
  - Controls use the existing pad system. Whether a car pad exists or needs adding is for the builder to find out.
  - A combined scene with all three robots is deferred until the robots work together.

## Tape guide

- **Generated, not drawn.** It is built from the same geometry source as the floor texture, as printable HTML (print to PDF on A4).
- **Overview page:**
  - The full arena, the tile grid labelled A–E / 1–5, and an arrow marking the airside.
  - Assembly order, and a note to write each tile's label on its underside.
- **One page per tile (25 pages):**
  - The tile at a fixed scale, in the tile-local frame, airside up.
  - Every tape piece numbered, with colour, width, start and end in mm, and length.
  - Arcs give the centre (always a tile corner), radius and start/end angles.
  - Markers and props on that tile, with their positions.
  - A cut list for the tile.
- **Curve tiles:**
  - Lay out each arc with a **trammel**: a flat strip pinned at the tile's inner corner, with holes at 140, 350 and 560 mm.
  - The guide also offers a 1:1 printable arc template on tiled A4 sheets with alignment marks.
  - Use flexible floor-marking tape, or narrow tape for the curves.
- **Tolerance:** ±3 mm, measured from the nearest seam.
- **Parts list:**
  - Tape length per colour and width, plus 15% waste.
  - ArUco prints: IDs 0–3 flat at 12 cm, IDs 4–5 upright at 9.6 cm.
  - Printed stand numbers.
  - Props with their sizes.
  - The arm plate.
  - The car's cargo tray.

## Left to the builder

- Which language and format the geometry source uses, and where the generators live (keep them runnable by a single npm or Python command).
- Texture rendering details, the colour values for each tape, the tape-to-pixel mapping, and EVA-like floor friction.
- The exact sizes and positions of the signs, the shape of the pier roof modules within the stated limits, and tree props.
- How the overhead camera reads ArUco markers. This spec only requires that all four are visible.
- Small layout fixes that keep every number in this document within ±1 cm and every anti-goal intact. Larger changes come back for review.
