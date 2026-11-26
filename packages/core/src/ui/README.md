# UI

## Overview

The VS Code-style workbench: Explorer, editor group with a CodeMirror view, terminal, controls panel, readouts,
view toolbar, pads, pop-out windows and the split dividers that size them. Every class here owns a piece of DOM
and is driven by `src/main.ts`; none of them steps physics or talks to ROS directly.

| File | Role |
| --- | --- |
| `explorer.ts` | Exercise groups and the current exercise's file list |
| `editor-group.ts` | Instructions tab + file tabs, Run/Stop/Reset/Save/Undock |
| `code-editor.ts` | CodeMirror 6 view with per-file state and error-line marking |
| `code-store.ts` | Autosave of the starter file in `localStorage` |
| `terminal.ts` | Prompt, history, completion, Ctrl-C, output queue |
| `terminal-panel.ts` | Terminal chrome and pop-out state |
| `terminal-commands.ts` | `CommandSet` routing for `ros2` and `mosquitto_*` |
| `panel.ts` | Actuator sliders/boxes, Restart/Pause |
| `readouts.ts` | Body poses and sensor values |
| `view-controls.ts` | View/inset selects, overlay menu, inset frame |
| `pad-panel.ts` | Vehicle pad (drive/omni/car/quad) |
| `duck-pad-panel.ts` | Microduck pad |
| `stick.ts` | Draggable joystick |
| `split.ts` | Draggable pane dividers |
| `popout.ts` | Move an element into its own window and back |
| `frame-loop.ts` | `requestAnimationFrame` loop, retargetable to a pop-out |
| `progress.ts` | Loading overlay |
| `errors.ts` | Error banner with an optional action |
| `drop.ts` | Drag-and-drop file/folder reading |
| `picker.ts` | Exercise index parsing and `?exercise=` resolution |
| `download.ts` | Save a text file |
| `icons.ts` | Inline SVG icons and button labels |
| `latest-only.ts` | Token guard for overlapping async loads |
| `log-format.ts` | `/rosout` log formatting |

## Interface

### Explorer and editor

- `Explorer` — `setExercises`, `setFiles`, `setActiveFile`; `themeOf(entry)`, `ExplorerHandlers`.
- `EditorGroup` — `active`, `code`, `show`, `openFile`, `activate`, `closeTab`, `insertCode`, `setPython`,
  `starterCode`, `showError`, `setPoppedOut`, `onMoved`, `flush`.
- `FileEditor`, `OpenFile`, `EditorGroupOptions`, `PythonStatus`, `RUN_NONE`, `LOADING`.
- `CodeEditor implements FileEditor` — `text`, `path`, `open`, `close`, `closeAll`, `setText`, `onChange`,
  `remount`, `focus`, `markError`.
- `CodeStore` — `load`, `save`, `clear`; `browserStorage`, `StorageGetter`.

### Terminal

- `Terminal` — `busy`, `focus`, `paste`, `submit`, `interrupt`, `clear`, `reveal`, `log`, `output`,
  `setLogsVisible`, `logsVisible`, `text`.
- `TerminalIO`, `TerminalBackend`.
- `TerminalPanel` — `setPoppedOut`, `onMoved`.
- `CommandSet`, `terminalBackend(sets)`.

### Controls and readouts

- `Panel` — `setPad`, `show`, `nudge`, `setDriven`, `setJoints`, `setCtrl`, `setPaused`; `PanelContent`,
  `PanelHandlers`, `formatAngle`, `niceStep`.
- `Readouts` — `show`, `update`; `ReadoutsContent`, `ReadoutSource`, `quatToRpy`.
- `ViewControls` — `show`, `overlays`, `labels`, `placeInset`; `ViewChoice`, `ViewOptions`, `ViewHandlers`,
  `OverlayChoice`.

### Pads

- `PadPanel` — `stick`, `setSelected`, `refresh`, `setDriven`.
- `DuckPadPanel` — `left`, `right`, `refresh`, `setDriven`.
- `Stick` — `value`, `setDisabled`.

### Chrome

- `Split` — `collapsed`, `openSize`, `shownSize`, `refresh`, `setCollapsed`, `toggle`, `setAway`;
  `SplitOptions`, `clampSize`, `SPLIT_STEP` (24).
- `PopOut` — `isOut`, `window`, `open`, `dock`; `PopOutOptions`.
- `FrameLoop` — `setWindow`.
- `LoadingOverlay` — `showEngine`, `showFiles`, `hide`, `visible`; `formatSize`.
- `ErrorBanner` — `show`, `clear`, `visible`.
- `LatestOnly` — `begin`, `isCurrent`.
- `readFileList(files)`, `readDataTransfer(dt)`, `Dropped`.
- `parseIndex(json)`, `resolveExerciseId(search, entries)`, `ExerciseIndexEntry`.
- `downloadText(doc, filename, text)`.
- `icon(doc, name)`, `setLabel(button, name, word, tip)`, `IconName`.
- `formatLog(log)`, `ConsoleKind`, `LogLike`.

## Invariants

- `[editor-group.ts:EditorGroup]` only autosaves the starter file; other files are read-only and never written
  back to storage.
- `[editor-group.ts:EditorGroup.flush]` must run before the exercise changes or the page hides, or the last
  edits are lost.
- `[editor-group.ts:EditorGroup]` keeps the starter's latest text in memory (`starterLive`), so closing its tab
  does not lose edits even when storage is blocked.
- `[code-editor.ts:CodeEditor]` keeps one `EditorState` per path, so undo history survives tab switches.
- `[code-editor.ts:CodeEditor.markError]` clears the error line as soon as the document changes.
- `[terminal.ts:Terminal.submit]` runs one command at a time; a second submit while `busy` is ignored.
- `[terminal.ts:MAX_LINES]` (2000) bounds the output buffer; older lines are dropped and a "skipped" line is
  shown.
- `[terminal.ts:Terminal]` queues program output to the next animation frame, so a print loop cannot force one
  layout per line.
- `[terminal.ts:Terminal]` only follows new output while the user is scrolled to the bottom.
- `[split.ts:clampSize]` always leaves `minOther` pixels for the other pane, plus any `reserve()`.
- `[split.ts:Split.apply]` calls `onResize` only when the shown size actually changed, so neighbouring dividers
  cannot ping-pong.
- `[popout.ts:PopOut]` moves the live element, not a copy: listeners, editor state and the WebGL context survive.
- `[popout.ts:PopOut.open]` returns `false` when the browser blocks the window; `src/main.ts` shows a banner.
- `[frame-loop.ts:FrameLoop.setWindow]` retargets the loop to the pop-out window, so a popped-out 3D view keeps
  animating.
- `[latest-only.ts:LatestOnly]` drops an overtaken load; `src/main.ts` checks `isCurrent` before activating.
- `[panel.ts:Panel.setDriven]` disables every slider and button while a Python program drives the robot.
- `[readouts.ts:Readouts.update]` refreshes at most every 100 ms unless forced, so the digits stay readable.
- `[view-controls.ts:ViewControls]` keeps overlays and labels ticked across exercises.
- `[code-store.ts:CodeStore]` silently ignores storage failures; autosave is a convenience, not a guarantee.
- `[explorer.ts:Explorer]` throws when a required selector is missing from `index.html`.

## Side Effects

- `[code-store.ts:CodeStore.save]` writes to `localStorage`; `[explorer.ts:Explorer]` and `[split.ts:Split]` also
  persist their state there.
- `[terminal.ts:Terminal.submit]` calls the backend, which publishes on the ROS graph or the MQTT broker.
- `[editor-group.ts:EditorGroup]` rewrites the rendered instructions to add copy and paste buttons; the block
  text itself is preserved.
- `[popout.ts:PopOut]` opens a browser window, copies the page's stylesheets into it, and closes it on `pagehide`.
- `[panel.ts:Panel]` calls `onCtrl` on every slider move, which writes actuator targets into the `Sim`.
- `[pad-panel.ts:PadPanel]` and `[duck-pad-panel.ts:DuckPadPanel]` press/release keys on the shared `HeldKeys`,
  so the screen, the keyboard and a gamepad feed one input.
- `[download.ts:downloadText]` creates an object URL and triggers a browser download.
- `[drop.ts:readDataTransfer]` reads dropped files into memory; `src/main.ts` turns them into an exercise.

## Verification

- Run: `npm test`
- Typecheck: `npm run typecheck`
