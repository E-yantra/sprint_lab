/** Boot: load MuJoCo, pick an exercise, wire engine + renderer + the VS Code-style workbench + drops. */
import './style.css';
import { loadMujocoOnce, type MainModule } from './engine/mujoco';
import { exerciseFiles, type ExerciseFile } from './exercise/files';
import {
  DROPPED_EXERCISE_PATH, httpFetchBytes, loadExerciseFromEntries, loadExerciseFromUrl, type LoadedExercise, type OnProgress,
} from './exercise/loader';
import { renderMarkdown } from './exercise/markdown';
import { registerOfflineCache, warmOfflineCache } from './offline';
import { pythonAssets, pythonFileUrls } from './python/assets';
import { PythonController } from './python/controller';
import { pythonUnavailable, shouldReloadForIsolation, type StorageLike } from './python/isolation';
import { PythonRuntime, type WorkerLike } from './python/runtime';
import { MjCameras } from './render/cameras';
import { MqttBroker } from './mqtt/broker';
import { MicroduckBrain } from './brains/microduck/brain';
import { loadBrainPolicies, type LoadedBrain } from './brains/microduck/policies';
import { DuckPad, mergeInputs } from './pad/duck';
import { readGamepad } from './pad/gamepad';
import { duckKeyInput, HeldKeys, JOINT_KEYS, PAD_KEYS, padInput } from './pad/keys';
import { browserOrt, ORT_WASM_URL } from './policy/browser-ort';
import { PolicyRuntimeError } from './policy/policy';
import { Pad } from './pad/pad';
import { createMqttCli, MQTT_HELP } from './mqtt/cli';
import { GeomMirror } from './render/geoms';
import { Overlay, type LabelKind, type OverlayLayer } from './render/overlay';
import { defaultCamera, hasWebGL, Viewer } from './render/viewer';
import { attachPresentation, loadPresentation } from './render/presentation';
import { complete, completionSources } from './ros/cli/complete';
import { createCli, type Cli } from './ros/cli/index';
import { controllerLayout } from './ros/config';
import { HELP as ROS2_HELP } from './ros/cli/parse';
import { Graph } from './ros/graph';
import { Interfaces, type Registry } from './ros/messages';
import { attachSimRos, type SimRos } from './ros/sim-ros';
import { Session } from './session';
import type { Sim } from './engine/sim';
import type { Manifest } from './exercise/manifest';
import { Spark, decodeFloor, parseArena, type Floor } from './firmware/spark';
import type { FirmwareBoard } from './firmware/board';
import { UnoBreadboard } from './firmware/uno';
import { UnoButtons } from './ui/uno-buttons';
import { AUTO_DURATION, AUTO_PRESSES, Task0Checker } from './firmware/checks';
import type { RunObserver } from './firmware/controller';
import type { SyncMessage } from './firmware/protocol';
import { RunLog } from './firmware/run-log';
import { buildSubmission, type Submission } from './firmware/submission';
import { ChecksPanel, SubmissionPanel } from './ui/task-panel';
import { Trail } from './render/trail';
import type { FromCompiler, ToCompiler } from './firmware/cc-worker';
import { FirmwareController, NEEDS_ISOLATION_C, type Port } from './firmware/controller';
import type { FromFirmware, ToFirmware } from './firmware/fw-worker';
import { BoardKeys } from './ui/spark-keys';
import { MyCode } from './ui/my-code';
import { BottomPanel, SerialMonitor } from './ui/serial-panel';
import { CodeEditor } from './ui/code-editor';
import { CodeStore } from './ui/code-store';
import { downloadBlob, downloadText } from './ui/download';
import { readDataTransfer, readFileList, type Dropped } from './ui/drop';
import { EditorGroup, type OpenFile } from './ui/editor-group';
import { ErrorBanner } from './ui/errors';
import { Explorer } from './ui/explorer';
import { FrameLoop } from './ui/frame-loop';
import { setLabel } from './ui/icons';
import { LatestOnly } from './ui/latest-only';
import { formatLog, type LogLike } from './ui/log-format';
import { DuckPadPanel } from './ui/duck-pad-panel';
import { PadPanel } from './ui/pad-panel';
import { Panel } from './ui/panel';
import { parseIndex, resolveExerciseId, type ExerciseIndexEntry } from './ui/picker';
import { PopOut } from './ui/popout';
import { GitPanel } from './ui/git-panel';
import type { DirLike } from './git/folder-fs';
import { LoadingOverlay } from './ui/progress';
import { Readouts } from './ui/readouts';
import { Split } from './ui/split';
import { terminalBackend } from './ui/terminal-commands';
import { TerminalPanel } from './ui/terminal-panel';
import { ViewControls, type OverlayChoice, type ViewChoice } from './ui/view-controls';

declare global {
  interface Window {
    simLab?: {
      session: Session;
      mirror: GeomMirror | null;
      overlay?: Overlay | null;
      viewer?: Viewer;
      graph?: Graph;
      /** Run one ros2 command line; stops it after `ms` and returns what it printed. */
      ros2?: (line: string, ms?: number) => Promise<string>;
      /** The Python runtime's state (for tests): idle, loading, ready, running, stopping, failed or unavailable. */
      python?: { state(): string };
      /** The C program (for tests): whether one runs, and the board's latest readings. */
      firmware?: {
        running(): boolean;
        readings(): unknown;
        pose(): { x: number; y: number; yaw: number } | null;
        /** The Uno breadboard (firmware.board uno): lit LED pins, and its push buttons. */
        uno?: { lit(): number[]; press(pin: 4 | 5 | 6 | 7, down: boolean): void };
        /** Graded tasks: the last run's submission payload (for the grading portal's API). */
        submission?(teamId: string): Promise<unknown>;
      };
    };
  }
}

const byId = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} is missing from index.html`);
  return node as T;
};

const base = new URL('./', document.baseURI);
const errors = new ErrorBanner(byId('error'));
const loading = new LoadingOverlay(byId('loading'));
const BLOCKED = 'The browser blocked the pop-out window. Allow pop-ups for this site, then try again.';
const NO_INSTRUCTIONS = '<p class="empty">This scene has no instructions.</p>';
const codeStore = new CodeStore();
/** The page's MQTT broker: shared by Python's paho-mqtt and the terminal's mosquitto commands. */
const broker = new MqttBroker();
/** Narrow screens use one column with the Explorer as a slide-over (style.css, max-width 900px). */
const narrow = window.matchMedia('(max-width: 900px)');
const loads = new LatestOnly();
const decode = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);

let session: Session;
let viewer: Viewer;
let canvas: HTMLCanvasElement;
let joints: Panel;
let readouts: Readouts;
let viewControls: ViewControls;
let mujoco: MainModule;
let mirror: GeomMirror | null = null;
/** MuJoCo's visual overlays over the 3D view; they compute nothing until one is ticked. */
let overlay: Overlay | null = null;
let cameras: MjCameras | null = null;
/** The exercise's presentation look: its URL, the loaded looks (by URL) and how to take the shown one off. */
const presentation = {
  url: null as string | null,
  looks: new Map<string, ReturnType<typeof loadPresentation>>(),
  detach: null as (() => void) | null,
};
/** Body the orbit camera stays centred on, or null. */
let followBody: string | null = null;
let graph: Graph | null = null;
let simRos: SimRos | null = null;
let cli: Cli | null = null;
let runtime: PythonRuntime | null = null;
let python: PythonController;
/** C programs (compile in the browser, run in lock-step with the physics). */
let firmware: FirmwareController;
/**
 * The running exercise's board (firmware.board) and its inputs, or null: the Spark (bot) with its
 * keyboard joystick and remote, or the Uno on a breadboard (uno) with its push buttons.
 */
let board: { dev: FirmwareBoard; bot: Spark | null; uno: UnoBreadboard | null; keys: { dispose(): void } } | null = null;
/** eLSI-Sprint: Task 0's checks or a graded task's run log, under the serial monitor (null for other exercises). */
let task: TaskWatch | null = null;
/** Under the editor: the terminal, or BUILD OUTPUT for C exercises. */
let bottomPanel: BottomPanel;
let gitPanel: GitPanel;
/** Under the 3D view for C exercises, in place of the controls pane. */
let serialMonitor: SerialMonitor;
let myCode: MyCode;
let explorer: Explorer;
let editors: EditorGroup;
let terminalPanel: TerminalPanel;
let splits: { explorer: Split; right: Split; terminal: Split; joints: Split };
let pops: { editor: PopOut; terminal: PopOut; view: PopOut };
let loop: FrameLoop;
let viewSize: ResizeObserver | null = null;
let index: ExerciseIndexEntry[] = [];
/** Listed exercise currently running, or null for a dropped scene. */
let currentId: string | null = null;
/** Name of the dropped scene shown as "Custom" in the Explorer. */
let customName: string | null = null;
let current: LoadedExercise | null = null;
/** The exercise's manual control (controls.pad): a vehicle pad, or key pairs on the arm's joints. */
let manual: {
  keys: HeldKeys;
  pad: Pad | null;
  panel: PadPanel | null;
  joints: Array<{ name: string; up: string; down: string }>;
  duck?: { pad: DuckPad; panel: DuckPadPanel };
} | null = null;
/** The running exercise's robot brain (policies driving the robot), and the policy files it holds. */
let brain: MicroduckBrain | null = null;
let brainFiles: LoadedBrain | null = null;
/** A frame whose stepping awaits a policy is still running: the next frame only draws. */
let framing = false;
/** Window the 3D view is in (the page, or its pop-out), which also hears the pad's keys. */
let viewWindow: Window = window;
/** Joint keys move a joint this fast (rad/s); Shift doubles it. */
const JOINT_RATE = Math.PI / 3;

const exerciseUrl = (id: string) => new URL(`exercises/${id}/`, base).href;

/** Open a listed exercise in place (no page reload); on failure the current one keeps running. */
async function switchTo(id: string, history: 'push' | 'keep'): Promise<void> {
  const ok = await openExercise((onProgress) => loadExerciseFromUrl(exerciseUrl(id), httpFetchBytes, onProgress), () => id);
  if (ok) {
    currentId = id;
    customName = null;
    if (history === 'push') window.history.pushState(null, '', `?exercise=${encodeURIComponent(id).replace(/%2F/g, '/')}`);
  }
  explorer.setExercises(index, currentId, customName);
}

const goToExercise = (id: string) => {
  void switchTo(id, 'push');
};

// Back/Forward between exercises opened from the Explorer.
window.addEventListener('popstate', () => {
  const pick = resolveExerciseId(location.search, index);
  if ('error' in pick) errors.show(pick.error);
  else if (pick.id !== currentId) void switchTo(pick.id, 'keep');
});

async function boot(): Promise<void> {
  if (!hasWebGL()) {
    errors.show('This simulator needs WebGL, which is off or unavailable in this browser.\n'
      + 'Use an up-to-date Chrome, Edge or Firefox with hardware acceleration enabled.');
    return;
  }
  if (import.meta.env.PROD) {
    registerOfflineCache();
    if (reloadIntoIsolation()) return;
  }
  const wasmBase = new URL('vendor/mujoco/', base).href;
  try {
    // Download the engine ourselves so the loading card can count megabytes.
    loading.showEngine(0);
    const wasm = await httpFetchBytes(`${wasmBase}mujoco.wasm`, (received) => loading.showEngine(received));
    mujoco = await loadMujocoOnce(wasmBase, wasm);
    session = new Session(mujoco);
  } catch (err) {
    loading.hide();
    errors.show(`Could not load the MuJoCo engine from ${wasmBase}mujoco.wasm\n${String(err)}`);
    return;
  }
  try {
    const bytes = await httpFetchBytes(new URL('vendor/ros/interfaces.json', base).href);
    graph = new Graph(new Interfaces(JSON.parse(decode(bytes)) as Registry));
    cli = createCli(graph, { readFile: (path) => (current?.files.has(path) ? decode(current.files.get(path)) : undefined) });
  } catch (err) {
    errors.show(`ROS features are unavailable: could not load vendor/ros/interfaces.json\n${String(err)}`);
  }

  canvas = byId<HTMLCanvasElement>('viewport');
  viewer = new Viewer(canvas);
  joints = new Panel(byId('joint-controls'), {
    onCtrl: (name, rad) => session.current?.sim.setCtrl(name, rad),
    onReset: resetSim,
    onPauseToggle: togglePause,
  });
  readouts = new Readouts(byId('readouts'));
  viewControls = new ViewControls(byId('view-host'), { onView: setView, onInset: setInset, onOverlays: setOverlays, onLabels: setLabels });
  setupWorkbench();
  watchViewSize(window);
  setupDrops();
  setupPopOuts();
  loop = new FrameLoop(window, frame);

  try {
    index = parseIndex(JSON.parse(decode(await httpFetchBytes(new URL('exercises/index.json', base).href))));
  } catch (err) {
    loading.hide();
    errors.show(err instanceof Error ? err.message : String(err));
    return;
  }
  const pick = resolveExerciseId(location.search, index);
  explorer.setExercises(index, 'id' in pick ? pick.id : null, null);
  if ('error' in pick) {
    loading.hide();
    errors.show(pick.error);
    return;
  }
  await switchTo(pick.id, 'keep');
  const hasPython = index.some((e) => e.python);
  // Python downloads in the background once the first exercise is open, so it is ready (and cached) when needed.
  if (hasPython) python.preload();
  // Keep everything needed on this device for flaky Wi-Fi (production only).
  if (import.meta.env.PROD) void warmOfflineCache(index.map((e) => exerciseUrl(e.id)), [...(hasPython && runtime ? pythonFileUrls(base.href) : []), ORT_WASM_URL]);
}

function sessionStore(): StorageLike | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Production: reload once so the service worker's isolation headers apply
 * (Python needs them). On a first visit the worker takes control only after
 * it installs, so check again then. True when the page is reloading.
 */
function reloadIntoIsolation(): boolean {
  const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!sw) return false;
  const check = () => {
    if (!shouldReloadForIsolation(window, Boolean(sw.controller), sessionStore(), Date.now())) return false;
    location.reload();
    return true;
  };
  if (check()) return true;
  sw.addEventListener('controllerchange', () => { check(); }, { once: true });
  return false;
}

function setupWorkbench(): void {
  const workbench = byId('workbench');
  const resize = () => viewer.resize();
  // The Explorer and the 3D pane share the workbench width: each leaves room for the
  // other plus a usable middle (MIDDLE_MIN), and re-limits the other when it changes.
  // Instructions and the 3D view start with half of what the Explorer leaves; the divider moves it.
  const equalShare = (): number => {
    const w = workbench.clientWidth;
    return w > 0 ? Math.max(280, Math.round((w - 220 - 8) / 2)) : 520;
  };
  const MIDDLE_MIN = 360 + 8; // + the two 4 px dividers
  let rightSplit: Split | null = null;
  const explorerSplit = new Split({
    container: workbench, handle: byId('explorer-handle'), axis: 'x', side: 'start', name: 'explorer',
    cssVar: '--explorer-w', key: 'simlab.split.explorer', defaultSize: 220, min: 160, minOther: MIDDLE_MIN,
    reserve: () => rightSplit?.shownSize ?? 0,
    collapsedSize: 28, collapsible: true, label: 'Resize the Explorer (double-click to hide)',
    onResize: () => { resize(); rightSplit?.refresh(); },
  });
  rightSplit = new Split({
    container: workbench, handle: byId('right-handle'), axis: 'x', side: 'end', name: 'right',
    cssVar: '--right-w', key: 'simlab.split.right.v2', defaultSize: equalShare(), min: 280, minOther: MIDDLE_MIN,
    reserve: () => explorerSplit.shownSize,
    label: 'Resize the 3D view', onResize: () => { resize(); explorerSplit.refresh(); },
  });
  explorerSplit.refresh();
  splits = {
    explorer: explorerSplit,
    right: rightSplit,
    terminal: new Split({
      container: byId('middle'), handle: byId('terminal-handle'), axis: 'y', side: 'end', name: 'terminal',
      cssVar: '--terminal-h', key: 'simlab.split.terminal', defaultSize: 240, min: 90, minOther: 120,
      collapsedSize: 32, collapsible: true, label: 'Resize the terminal (double-click to collapse)', onResize: () => undefined,
    }),
    joints: new Split({
      container: byId('right'), handle: byId('joints-handle'), axis: 'y', side: 'end', name: 'joints',
      cssVar: '--joints-h', key: 'simlab.split.joints', defaultSize: 300, min: 90, minOther: 160,
      collapsedSize: 32, collapsible: true, label: 'Resize the joints panel (double-click to collapse)', onResize: resize,
    }),
  };
  explorer = new Explorer(byId('explorer'), {
    onExercise: goToExercise,
    onFile: openFile,
    // On narrow screens « closes the slide-over; on wide ones it collapses the Explorer.
    onHide: () => (narrow.matches ? document.body.classList.remove('explorer-shown') : splits.explorer.setCollapsed(true)),
    onShow: () => splits.explorer.setCollapsed(false),
  });
  // Narrow screens: ☰ opens the Explorer as a slide-over; any pick closes it.
  setLabel(byId('explorer-open'), 'menu', '', 'Show the Explorer');
  byId('explorer-open').addEventListener('click', () => document.body.classList.toggle('explorer-shown'));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.body.classList.remove('explorer-shown');
  });
  byId('explorer').addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('li')) document.body.classList.remove('explorer-shown');
  });
  editors = new EditorGroup(document, {
    createEditor: (parent) => new CodeEditor(parent),
    store: codeStore,
    download: (filename, text) => downloadText(editors.element.ownerDocument, filename, text),
    onPopOutToggle: () => togglePop(pops.editor),
    onActivate: (path) => explorer.setActiveFile(path || 'exercise.md'),
    onRun: runStarter,
    onStop: () => (current?.parsed.manifest.firmware ? firmware.stop() : python.stop()),
    onRetry: () => (current?.parsed.manifest.firmware ? firmware.retry() : python.retry()),
    onPasteCommand: (command) => {
      if (pops.terminal.isOut) pops.terminal.window.focus();
      terminalPanel.terminal.paste(command);
    },
  });
  byId('editor-slot').replaceChildren(editors.element);
  const mqttCli = createMqttCli(broker, (path) => (current?.files.has(path) ? decode(current.files.get(path)) : undefined));
  terminalPanel = new TerminalPanel(document, terminalBackend([
    {
      words: ['ros2'],
      help: ROS2_HELP,
      run: (line, io, signal) => {
        if (cli) return cli.run(line, io, signal);
        io.err('ROS is unavailable: vendor/ros/interfaces.json did not load.');
        return Promise.resolve(1);
      },
      complete: (line) => (graph ? complete(line, completionSources(graph)) : { line, options: [] }),
    },
    { words: ['mosquitto_sub', 'mosquitto_pub'], help: MQTT_HELP, run: mqttCli.run, complete: mqttCli.complete },
  ]), { onPopOutToggle: () => togglePop(pops.terminal) });
  gitPanel = new GitPanel(document, {
    folder: () => (myCode?.linkedFolder ?? null) as unknown as DirLike | null,
    onFilesChanged: (paths) => myCode?.reloadFromGit(paths) ?? Promise.resolve(),
    afterClone: () => myCode?.afterClone() ?? Promise.resolve(0),
  });
  bottomPanel = new BottomPanel(document, terminalPanel.element, gitPanel.element);
  byId('terminal-slot').replaceChildren(bottomPanel.element);
  serialMonitor = new SerialMonitor(document, {
    onSend: (text) => firmware.sendSerial(text),
    onRestart: resetSim,
    onPauseToggle: togglePause,
  });
  byId('serial-slot').replaceChildren(serialMonitor.element);
  myCode = new MyCode(byId('my-code'), codeStore, {
    current: () => (current ? editors.exerciseKey : null),
    currentFiles: () => {
      const starter = editors.starterCode();
      return starter ? { [starter.path]: starter.text } : {};
    },
    onRestored: (_file, text) => editors.replaceStarter(text),
    flush: () => editors.flush(),
    locked: () => editors.isLocked,
    download: (name, blob) => downloadBlob(document, name, blob),
  });
  window.addEventListener('pagehide', () => editors.flush());
  if (graph) {
    graph.createSubscription(graph.addNode('_console', '/', 'ui'), '/rosout', 'rcl_interfaces/msg/Log', (log) => {
      const { kind, text } = formatLog(log as unknown as LogLike);
      terminalPanel.terminal.log(kind, text);
    });
  }
  setupPython();
  setupFirmware();
}

/** C exercises: the in-browser compiler and the firmware runner (they need SharedArrayBuffer, like Python). */
function setupFirmware(): void {
  const reason = pythonUnavailable(window) === null ? null : NEEDS_ISOLATION_C;
  const deps = reason === null ? {
    createCompiler: () => new Worker(new URL('./firmware/cc-worker.ts', import.meta.url), { type: 'module' }) as unknown as Port<ToCompiler, FromCompiler>,
    createFirmware: () => new Worker(new URL('./firmware/fw-worker.ts', import.meta.url), { type: 'module' }) as unknown as Port<ToFirmware, FromFirmware>,
    clangBase: new URL('vendor/wasm-clang/', base).href,
    runtimeUrl: (b: string) => new URL(`vendor/firmware/${b}.json`, base).href,
  } : null;
  firmware = new FirmwareController(deps, {
    setStatus: (status, detail) => {
      if (current?.parsed.manifest.firmware) editors.setPython(status, detail);
    },
    build: (kind, text) => bottomPanel.build(kind, text),
    serial: (stream, text) => serialMonitor.serial(stream, text),
    // Both are always shown for C exercises: just reopen the one the program writes to.
    showTab: (tab) => {
      const split = tab === 'build' ? splits.terminal : splits.joints;
      if (split.collapsed) split.setCollapsed(false);
    },
    showError: showErrorIn,
    setDriving: (driving) => {
      serialMonitor.setSendable(driving);
      serialMonitor.setStatus(driving ? 'running' : '');
    },
    setStuck: (stuck) => {
      if (!board) return;
      serialMonitor.setStatus(stuck ? 'stuck' : firmware.running ? 'running' : '');
      if (stuck) {
        serialMonitor.serial('system', 'Your program has not let time move for 2 s: it may be stuck in a loop that never calls delay() or millis() or touches a pin. Press Stop.');
      }
    },
  }, reason ?? '');
}

/** Build and run the C starter (with its current edits) and its firmware: files. */
function runFirmware(): void {
  const fw = current?.parsed.manifest.firmware;
  const sim = session.current?.sim;
  const starter = editors.starterCode();
  if (!fw || !sim || !board || !starter || !current) return;
  const files: Record<string, string> = {};
  for (const path of fw.files) files[path] = decode(current.files.get(path));
  files[starter.path] = starter.text;
  editors.flush();
  void firmware.buildAndRun({ board: fw.board, files, main: starter.path }, sim, board.dev);
}

/** Python for the exercises: unavailable (with the reason) on insecure or non-isolated pages. */
function setupPython(): void {
  const reason = graph ? pythonUnavailable(window) : 'Python needs the ROS interfaces (vendor/ros/interfaces.json), which did not load.';
  if (reason === null && graph) {
    runtime = new PythonRuntime({
      createWorker: () => new Worker(new URL('./python/worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
      assets: pythonAssets(base.href),
      graph,
      broker,
      output: (stream, text) => terminalPanel.terminal.output(stream, text),
      onState: () => python.onState(),
    });
  }
  python = new PythonController(runtime, {
    setStatus: (status, detail) => {
      if (!current?.parsed.manifest.firmware) editors.setPython(status, detail);
    },
    output: (stream, text) => terminalPanel.terminal.output(stream, text),
    showError: showErrorIn,
    setDriving: (driving) => {
      joints.setDriven(driving);
      setManualDriven(driving);
      const sim = session.current?.sim;
      if (!driving && sim) joints.setCtrl(sim.getCtrl());
    },
  }, reason ?? '');
}

/** Run the exercise's starter (with its current edits) and its python: files. */
function runStarter(): void {
  if (current?.parsed.manifest.firmware) {
    runFirmware();
    return;
  }
  const starter = editors.starterCode();
  if (!starter || !current) return;
  const files: Record<string, string> = {};
  for (const path of current.parsed.manifest.python?.files ?? []) files[path] = decode(current.files.get(path));
  files[starter.path] = starter.text;
  void python.run({ files, main: starter.path });
}

/** Open the exercise file a run failed in, at the failing line. */
function showErrorIn(file: string, line: number): void {
  if (!current) return;
  const listed = exerciseFiles(current.parsed, current.files, true).find((f) => f.path === file);
  if (listed) editors.showError({ path: file, text: decode(current.files.get(file)), readOnly: listed.readOnly }, line);
}

function setupPopOuts(): void {
  const viewButton = byId<HTMLButtonElement>('popout-view');
  const middle = byId('middle');
  const right = byId('right');
  pops = {
    view: new PopOut(window, byId('view-host'), {
      name: 'simlab-view', title: '3D view · e-Yugma Playground', width: 960, height: 640,
      awayText: 'The 3D view is in its own window.',
      onMoved: (win) => {
        viewWindow = win;
        if (win !== window) manual?.keys.attach(win);
        loop.setWindow(win);
        viewer.useWindow(win);
        watchViewSize(win);
        if (win === window) setLabel(viewButton, 'undock', 'Undock', 'Open the 3D view in its own window');
        else setLabel(viewButton, 'dock', 'Dock', 'Put the 3D view back in the page');
        right.classList.toggle('view-away', win !== window);
      },
    }),
    editor: new PopOut(window, editors.element, {
      name: 'simlab-editor', title: 'Editor · e-Yugma Playground', width: 900, height: 700,
      awayText: 'The editor is in its own window.',
      onMoved: (win) => {
        editors.onMoved();
        editors.setPoppedOut(win !== window);
        middle.classList.toggle('editor-away', win !== window);
      },
    }),
    terminal: new PopOut(window, terminalPanel.element, {
      name: 'simlab-terminal', title: 'Terminal · e-Yugma Playground', width: 820, height: 520,
      awayText: 'The terminal is in its own window.',
      onMoved: (win) => {
        terminalPanel.onMoved();
        terminalPanel.setPoppedOut(win !== window);
        splits.terminal.setAway(win !== window && !bottomPanel.isFirmware);
        bottomPanel.setTerminalAway(win !== window);
      },
    }),
  };
  setLabel(viewButton, 'undock', 'Undock', 'Open the 3D view in its own window');
  viewButton.addEventListener('click', () => togglePop(pops.view));
}

function togglePop(pop: PopOut): void {
  if (pop.isOut) pop.dock();
  else if (!pop.open()) errors.show(BLOCKED);
}

/** Resize the 3D view whenever its canvas changes size, in whichever window it lives. */
function watchViewSize(win: Window): void {
  viewSize?.disconnect();
  const Observer = (win as Window & typeof globalThis).ResizeObserver;
  viewSize = new Observer(() => {
    viewer.resize();
    placeInsetFrame();
  });
  viewSize.observe(canvas);
  viewer.resize();
}

function setView(choice: ViewChoice): void {
  followBody = choice.kind === 'follow' ? choice.body : null;
  viewer.setView(choice.kind === 'camera' ? choice.index : null);
}

function setInset(index: number | null): void {
  viewer.setInset(index);
  placeInsetFrame();
}

const ROBOT_CHOICES: OverlayChoice[] = ['seeThrough', 'collision', 'hulls'];

function setOverlays(choices: OverlayChoice[]): void {
  overlay?.setLayers(choices.filter((c): c is OverlayLayer => !ROBOT_CHOICES.includes(c) && c !== 'presentation'));
  void showPresentation(choices.includes('presentation'));
  mirror?.setSeeThrough(choices.includes('seeThrough'));
  mirror?.setCollision(choices.includes('collision'));
  mirror?.setHulls(choices.includes('hulls'));
  syncOverlay();
}

/** Show or hide the exercise's presentation look, fetching it the first time it is shown. */
async function showPresentation(on: boolean): Promise<void> {
  presentation.detach?.();
  presentation.detach = null;
  const url = presentation.url;
  if (!on || !url) return;
  let look = presentation.looks.get(url);
  if (!look) {
    look = loadPresentation(url);
    presentation.looks.set(url, look);
  }
  try {
    const { spec, group } = await look;
    // Still wanted, for the same exercise, and not already shown by a later call?
    if (presentation.url !== url || presentation.detach || !viewControls.overlays.includes('presentation')) return;
    presentation.detach = attachPresentation(viewer, group, spec);
  } catch (err) {
    presentation.looks.delete(url);
    errors.show(`The presentation view could not load: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function setLabels(kind: LabelKind): void {
  overlay?.setLabels(kind);
  syncOverlay();
}

/** Recompute the overlays now (also while paused) and colour the robot by island when asked. */
function syncOverlay(): void {
  const sim = session.current?.sim;
  if (sim && !sim.disposed) overlay?.sync(sim.data);
  mirror?.tint(overlay?.islandColors ?? null);
}

function placeInsetFrame(): void {
  const index = viewer.inset;
  const names = session.current?.sim.cameras ?? [];
  viewControls.placeInset(viewer.insetRect(), index === null ? '' : names[index]);
}

/**
 * Load + activate; on failure show the error and keep whatever was running.
 * A load overtaken by a newer one is dropped (returns false).
 */
async function openExercise(load: (onProgress: OnProgress) => Promise<LoadedExercise>, codeKey: () => string): Promise<boolean> {
  const token = loads.begin();
  try {
    const exercise = await load((progress) => {
      if (loads.isCurrent(token)) loading.showFiles(progress);
    });
    if (!loads.isCurrent(token)) return false;
    let nextBrain: LoadedBrain | null = null;
    // The runtime failing to start (offline before its first download) is not the exercise's fault:
    // the robot still opens, holding its home pose, and the page says why.
    let runtimeFailure: string | null = null;
    if (exercise.parsed.manifest.brain) {
      try {
        nextBrain = await loadBrainPolicies(browserOrt(), exercise);
      } catch (err) {
        if (!(err instanceof PolicyRuntimeError)) throw err;
        runtimeFailure = err.message;
      }
    }
    // A board's floor (the line image its sensors read) is decoded before the scene replaces the old one.
    let nextFloor: Floor | null = null;
    const fwConfig = exercise.parsed.manifest.firmware;
    // A Spark page: a C exercise, or a page about one (Start here, the task overviews) that shows the
    // Spark but has no sketch. These show BUILD OUTPUT, not the ROS terminal, and the world waits.
    const sparkPage = Boolean(fwConfig) || Object.values(exercise.parsed.manifest.files).some((f) => f.includes('/robots/spark/'));
    if (fwConfig?.board === 'spark') nextFloor = await loadFloor(exercise);
    if (!loads.isCurrent(token)) {
      await nextBrain?.release();
      return false;
    }
    let activated;
    // Free the overlays' MuJoCo memory before the new scene compiles: the 512 MB Hola scenes need the heap in one piece.
    overlay?.setLayers([]);
    overlay?.setLabels('none');
    try {
      activated = session.activate(exercise, nextBrain ? (s) => nextBrain.check(s) : undefined);
    } catch (err) {
      setOverlays(viewControls.overlays); // the old exercise keeps running, with its overlays
      setLabels(viewControls.labels);
      await nextBrain?.release();
      throw err;
    }
    const { sim } = activated;
    firmware.exerciseOpened(false);
    board?.keys.dispose();
    board = null;
    task?.dispose();
    task = null;
    brain = null;
    void brainFiles?.release();
    brainFiles = nextBrain;
    const keyframe = exercise.parsed.manifest.keyframe;
    if ((nextBrain || runtimeFailure) && keyframe) {
      brain = new MicroduckBrain(sim, nextBrain?.policies ?? null, {
        keyframe,
        unavailable: 'The policy runtime (onnxruntime-web) could not start. Reload the page when the network is back.',
      });
      sim.setControlLoop(brain);
      sim.onControlError((err) => {
        setPausedUi(true);
        errors.show(`The robot's brain stopped: ${err instanceof Error ? err.message : String(err)}`, { label: 'Reset', run: resetSim });
      });
    }
    broker.reset('the exercise changed');
    const { manifest, body } = exercise.parsed;
    simRos?.dispose();
    simRos = null;
    simRos = graph ? attachSimRos(graph, sim, controllerLayout(sim, manifest.ros), { reset: resetSim }) : null;
    presentation.detach?.();
    presentation.detach = null;
    presentation.url = manifest.presentation ? exercise.assetUrl(manifest.presentation) ?? null : null;
    mirror = new GeomMirror(sim.model);
    viewer.setMirror(mirror);
    overlay = new Overlay(mujoco, sim.model);
    viewer.setOverlay(overlay);
    overlay.setLabels(viewControls.labels);
    setOverlays(viewControls.overlays);
    cameras = new MjCameras(sim.model);
    cameras.sync(sim.data);
    viewer.setCameras(cameras);
    const { position, target, follow, view, inset } = manifest.camera ?? {};
    viewer.setCamera(position && target ? { position, target } : defaultCamera(sim.model.stat.center, sim.model.stat.extent));
    viewer.setGrid(manifest.grid, sim.floorZ);
    viewControls.show({ follows: sim.freeBodies, cameras: sim.cameras, initial: { follow, view, inset }, presentation: presentation.url !== null });
    byId('title').textContent = manifest.title;
    const hand = setupManual(sim, manifest.controls);
    if (fwConfig?.board === 'spark' && nextFloor) {
      const bot = new Spark(mujoco, sim, nextFloor);
      bot.autodrive = fwConfig.autodrive ?? null;
      sim.onBeforeStep(() => bot.applyMotors());
      const keys = new BoardKeys({
        onJoystick: (bits) => firmware.setJoystick(bits),
        onIr: (command, repeat) => firmware.pressIr(command, repeat),
      });
      keys.attach(window);
      if (viewWindow !== window) keys.attach(viewWindow);
      board = { dev: bot, bot, uno: null, keys };
      hand.hide.push(...sim.actuators.map((a) => a.name)); // the program drives the motors
    } else if (fwConfig?.board === 'uno') {
      const uno = new UnoBreadboard(sim);
      const buttons = new UnoButtons(document, { onPress: (pin, down) => uno.press(pin, down) });
      byId('view-host').append(buttons.element);
      buttons.attach(window);
      if (viewWindow !== window) buttons.attach(viewWindow);
      board = { dev: uno, bot: null, uno, keys: buttons };
    }
    joints.show({
      actuators: sim.actuators,
      units: manifest.controls.units,
      hide: [...manifest.controls.hide, ...hand.hide],
      labels: manifest.controls.labels,
      ctrl: sim.getCtrl(),
      input: manifest.controls.input,
      keys: hand.keys,
    });
    // A Spark page's world waits: the simulation starts when Build & Run starts the program.
    if (sparkPage) sim.pause();
    setPausedUi(sim.paused);
    readouts.show({ bodies: sim.freeBodies, sensors: sim.sensors, units: manifest.controls.units });
    readouts.update(sim, true);
    editors.setLanguage(fwConfig ? 'cpp' : 'python'); // before show(): the instructions' Copy buttons follow it
    editors.setLocked(Boolean(fwConfig?.submission)); // graded tasks: no copy out of the instructions, no paste in
    showWorkbench(exercise, codeKey(), body.trim() ? renderMarkdown(body, exercise.assetUrl) : NO_INSTRUCTIONS);
    // C exercises: BUILD OUTPUT under the editor and the SERIAL MONITOR in place of the controls pane.
    bottomPanel.setFirmware(sparkPage);
    byId('workbench').classList.toggle('firmware', Boolean(fwConfig));
    if (fwConfig) {
      serialMonitor.clear();
      serialMonitor.setKeys(fwConfig.board);
    }
    if (fwConfig && board && (fwConfig.checks || fwConfig.submission)) task = new TaskWatch(exercise, sim, board);
    python.exerciseOpened(Boolean(manifest.python));
    firmware.exerciseOpened(Boolean(fwConfig));
    if (!fwConfig) python.onState();
    sim.onUnstable(() => {
      simRos?.abortAll('The simulation became unstable and was reset.');
      setPausedUi(true);
      errors.show('The simulation became unstable and MuJoCo reset it.', { label: 'Reset', run: resetSim });
    });
    document.title = `${manifest.title} · e-Yugma Playground`;
    errors.clear();
    if (runtimeFailure) errors.show(`${runtimeFailure}. The robot opens holding its home pose; reload the page to try again.`, { label: 'Reload', run: () => location.reload() });
    window.simLab = {
      session, mirror, overlay, viewer, graph: graph ?? undefined, ros2: ros2Text, python: { state: () => runtime?.state ?? 'unavailable' },
      firmware: {
        running: () => firmware.running,
        readings: () => board?.bot?.read() ?? null,
        pose: () => board?.bot?.pose() ?? null,
        uno: board?.uno ? { lit: () => board?.uno?.litPins() ?? [], press: (pin: 4 | 5 | 6 | 7, down: boolean) => board?.uno?.press(pin, down) } : undefined,
        submission: (teamId: string) => task?.submission(teamId) ?? Promise.resolve(null),
      },
    };
    return true;
  } catch (err) {
    if (loads.isCurrent(token)) errors.show(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    if (loads.isCurrent(token)) loading.hide();
  }
}

/** Instructions and the starter in the editor group; the exercise's files in the Explorer. */
function showWorkbench(exercise: LoadedExercise, key: string, instructionsHtml: string): void {
  current = exercise;
  const files = exerciseFiles(exercise.parsed, exercise.files, exercise.parsed.body.trim() !== '');
  const starter = files.find((f) => (f.kind === 'python' || f.kind === 'cpp') && !f.readOnly);
  editors.show(key, instructionsHtml, starter ? { path: starter.path, text: decode(exercise.files.get(starter.path)) } : null);
  explorer.setFiles(files, 'exercise.md');
}

function openFile(file: ExerciseFile): void {
  if (!current) return;
  if (file.kind === 'instructions') {
    editors.activate('');
    return;
  }
  const open: OpenFile = { path: file.path, text: decode(current.files.get(file.path)), readOnly: file.readOnly };
  editors.openFile(open);
}

function openDropped(dropped: Promise<Dropped>): void {
  let name = 'dropped';
  void openExercise(async (onProgress) => {
    const d = await dropped;
    name = d.name;
    return loadExerciseFromEntries(d.entries, {
      name: d.name,
      appExerciseUrl: new URL(DROPPED_EXERCISE_PATH, base).href,
      fetchBytes: httpFetchBytes,
      makeObjectUrl: (path, bytes) => URL.createObjectURL(new Blob([bytes.slice()], { type: mimeFor(path) })),
      onProgress,
    });
  }, () => `dropped:${name}`).then((ok) => {
    if (!ok) return;
    currentId = null;
    customName = name;
    explorer.setExercises(index, null, customName);
    window.history.pushState(null, '', location.pathname);
  });
}

function mimeFor(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const types: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  };
  return types[ext] ?? '';
}

function setupDrops(): void {
  const overlay = byId('drop-overlay');
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    overlay.hidden = false;
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) overlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    overlay.hidden = true;
    if (e.dataTransfer) openDropped(readDataTransfer(e.dataTransfer));
  });
  for (const id of ['open-zip', 'open-folder']) {
    const input = byId<HTMLInputElement>(id);
    input.addEventListener('change', () => {
      if (input.files && input.files.length > 0) openDropped(readFileList(input.files));
      document.body.classList.remove('explorer-shown');
      input.value = '';
    });
  }
}

/**
 * Manual control for this exercise (controls.pad): a pad above the sliders for a
 * vehicle, or keys on the arm's joints. Returns the actuators the pad drives (left
 * out of the sliders) and the keys to show next to joint labels.
 */
function setupManual(sim: Sim, controls: Manifest['controls']): { hide: string[]; keys: Record<string, string> } {
  manual?.keys.dispose();
  manual?.pad?.dispose();
  manual = null;
  joints.setPad(null);
  const settings = controls.pad;
  if (!settings) return { hide: [], keys: {} };
  const keys = new HeldKeys(PAD_KEYS[settings.kind], (n) => selectRobot(n - 1));
  keys.attach(window);
  if (viewWindow !== window) keys.attach(viewWindow);
  if (settings.kind === 'duck') {
    // The brain drives every servo: no sliders, the duck pad instead.
    const panel = new DuckPadPanel(document, keys);
    joints.setPad(panel.element);
    manual = { keys, pad: null, panel: null, joints: [], duck: { pad: new DuckPad(), panel } };
    setManualDriven(python.running);
    return { hide: sim.actuators.map((a) => a.name), keys: {} };
  }
  if (settings.kind === 'joints') {
    const names = sim.actuators.map((a) => a.name).filter((n) => !controls.hide.includes(n)).slice(0, JOINT_KEYS.length);
    const pairs = names.map((name, i) => ({ name, up: JOINT_KEYS[i][0], down: JOINT_KEYS[i][1] }));
    manual = { keys, pad: null, panel: null, joints: pairs };
    setManualDriven(python.running);
    return { hide: [], keys: Object.fromEntries(pairs.map((p) => [p.name, `${p.up.slice(3)}/${p.down.slice(3)}`])) };
  }
  const pad = Pad.create(sim, settings.kind, settings.speed);
  if (typeof pad === 'string') {
    keys.dispose();
    const note = document.createElement('p');
    note.className = 'pad-note';
    note.textContent = `controls.pad: ${pad}`;
    joints.setPad(note);
    return { hide: [], keys: {} };
  }
  const panel = new PadPanel(document, settings.kind, keys, pad.robots, { onSelect: selectRobot });
  joints.setPad(panel.element);
  manual = { keys, pad, panel, joints: [] };
  setManualDriven(python.running);
  return { hide: pad.driven, keys: {} };
}

function selectRobot(index: number): void {
  if (!manual?.pad || !manual.panel) return;
  manual.pad.select(index);
  manual.panel.setSelected(manual.pad.selected);
}

/** While a program drives the robot, manual control is off everywhere. */
function setManualDriven(driven: boolean): void {
  if (!manual) return;
  manual.keys.setEnabled(!driven);
  manual.pad?.setEnabled(!driven);
  manual.duck?.panel.setDriven(driven);
  manual.panel?.setDriven(driven);
}

/** Each frame: the pad's input to the robot, or held joint keys to the arm. */
function driveManually(dt: number): void {
  if (!manual) return;
  if (manual.duck) {
    const { pad, panel } = manual.duck;
    const held = manual.keys;
    const gamepad = readGamepad(navigator.getGamepads?.());
    const input = mergeInputs(duckKeyInput((code) => held.has(code), panel.left, panel.right), gamepad);
    const { target, requests } = pad.update(input, Math.min(dt, 0.1), gamepad !== null);
    if (brain) {
      brain.setTarget(target);
      for (const r of requests) brain.request(r);
    }
    const note = gamepad && !gamepad.standard ? ' (This gamepad has no standard layout: only its left stick is used.)' : '';
    panel.refresh(pad.mode, brain?.status ?? null, input.held, note);
    return;
  }
  const { keys, pad, panel } = manual;
  if (pad && panel) {
    pad.update(padInput(pad.kind, (code) => keys.has(code), panel.stick));
    panel.refresh(pad.readout());
  }
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2 : 1;
  for (const j of manual.joints) {
    const dir = (keys.has(j.up) ? 1 : 0) - (keys.has(j.down) ? 1 : 0);
    if (dir) joints.nudge(j.name, dir * JOINT_RATE * fast * Math.min(dt, 0.1));
  }
}

function resetSim(): void {
  const sim = session.current?.sim;
  if (!sim) return;
  sim.reset();
  brain?.reset();
  firmware.restart(); // the board's reset button: the program starts again from the top
  manual?.duck?.pad.reset();
  manual?.pad?.reset();
  simRos?.abortAll('Simulation was reset');
  joints.setCtrl(sim.getCtrl());
  setPausedUi(sim.paused);
  readouts.update(sim, true);
  errors.clear();
}

/** Pause state on the joints panel and on the serial monitor (C exercises). */
function setPausedUi(paused: boolean): void {
  joints.setPaused(paused);
  serialMonitor.setPaused(paused);
}

function togglePause(): void {
  const sim = session.current?.sim;
  if (!sim) return;
  if (sim.paused) sim.resume();
  else sim.pause();
  setPausedUi(sim.paused);
}

function frame(dt: number): void {
  const sim = session.current?.sim;
  if (sim && mirror && !framing) {
    driveManually(dt);
    if (sim.controlled) {
      // A policy's action is awaited inside the step; onnxruntime settles without yielding to the
      // event loop, so this still completes before the frame is painted.
      framing = true;
      void sim.advanceAsync(dt).finally(() => {
        framing = false;
        afterStep(sim);
        viewer.render();
      });
      return;
    }
    sim.advance(dt);
    afterStep(sim);
  }
  viewer.render();
}

/** After a frame's physics: the ROS and Python clocks, the 3D view's copy of the scene, the panels. */
function afterStep(sim: Sim): void {
  if (sim.disposed) return;
  simRos?.tick();
  runtime?.tick(sim.time);
  if (python.running) joints.setCtrl(sim.getCtrl());
  mirror?.sync(sim.data);
  syncOverlay();
  cameras?.sync(sim.data);
  if (followBody) viewer.follow(sim.getBodyPosition(followBody));
  joints.setJoints(sim.getJoints());
  readouts.update(sim);
  updateBoard();
  showSimTime(sim.time);
}

/** The simulation clock over the 3D view (tenths of a second; the DOM is touched only when it changes). */
let shownTenths = -1;
function showSimTime(seconds: number): void {
  const tenths = Math.floor(seconds * 10);
  if (tenths === shownTenths) return;
  shownTenths = tenths;
  const el = document.getElementById('sim-clock');
  if (el) el.textContent = `Sim time ${(tenths / 10).toFixed(1)} s`;
}

/** Each frame: the program's serial output, the Uno's LEDs and buttons in the 3D view, and the task panel. */
function updateBoard(): void {
  const text = firmware.takeSerial();
  if (text) serialMonitor.serial('out', text);
  task?.frame();
  const uno = board?.uno;
  if (uno && mirror) {
    for (const l of uno.lights()) mirror.glow(l.geom, l.color, l.level);
    for (const [pin, geom] of uno.buttonGeoms) mirror.glow(geom, [0.95, 0.7, 0.24], uno.isPressed(pin) ? 0.35 : 0);
  }
}

/** The floor a Spark's line sensors see: firmware.arena (arena.json) and its image, or a plain white floor. */
async function loadFloor(exercise: LoadedExercise): Promise<Floor> {
  const path = exercise.parsed.manifest.firmware?.arena;
  const arena = parseArena(path && exercise.files.has(path) ? JSON.parse(decode(exercise.files.get(path))) : { floorSize: [4, 4], floorImage: null, floorValue: 0.9 });
  const image = arena.floorImage ? exercise.files.get(arena.floorImage) ?? null : null;
  if (arena.floorImage && !image) throw new Error(`firmware.arena: ${arena.floorImage} is not among the exercise's files (add it under files:)`);
  return decodeFloor(arena, image);
}

async function ros2Text(line: string, ms = 3000): Promise<string> {
  if (!cli) return 'ROS is unavailable';
  const lines: string[] = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    await cli.run(line, { out: (l) => lines.push(l), err: (l) => lines.push(l) }, ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
  return lines.join('\n');
}

void boot();

/**
 * eLSI-Sprint exercises: watches every run of the program (RunObserver) and
 * shows the result under the serial monitor. Task 0 (firmware.checks): the
 * checks tick while it runs, and "Check my code" reruns it with automatic
 * button presses. Graded tasks (firmware.submission): every run starts with the
 * robot at its start pose (the world is reset), is logged at 20 Hz, and the
 * last run can be saved as the team's submission.
 */
class TaskWatch implements RunObserver {
  private readonly checks: ChecksPanel | null = null;
  private readonly submit: SubmissionPanel | null = null;
  private checker: Task0Checker | null = null;
  private readonly log: RunLog;
  /** firmware.trail: the robot's path on the floor during the run. */
  private trail: Trail | null = null;
  /** The arena's END box (arena.json endBox, Task 2A/2B), and when this run's robot first got its centre into it. */
  private readonly endBox: { centre: [number, number]; size: [number, number] } | null = null;
  private reachedAt: number | null = null;
  private runFiles: { files: Record<string, string>; main: string } | null = null;
  private running = false;
  /** "Check my code" in progress: the run's start time and when it is over. */
  private auto: { start: number; until: number } | null = null;
  /** performance.now() when "Check my code" was pressed (a build that never starts gives up after 2 minutes). */
  private autoPressed = 0;
  private lastPaint = 0;
  /** The last "Check my code" verdict stays in the header until the next run starts. */
  private verdictShown = false;

  constructor(private readonly exercise: LoadedExercise, private readonly sim: Sim, private readonly dev: NonNullable<typeof board>) {
    const fw = exercise.parsed.manifest.firmware!;
    this.log = new RunLog();
    const slot = byId('serial-slot');
    if (fw.checks) {
      const kind = fw.checks;
      this.checks = new ChecksPanel(document, { onCheck: () => this.startAutoCheck() });
      this.checks.show(new Task0Checker(kind, '').items().map((i) => (i.state === 'fail' ? { ...i, state: 'waiting' as const, detail: '' } : i)));
      slot.append(this.checks.element);
    }
    if (fw.arena && exercise.files.has(fw.arena)) {
      const arena = JSON.parse(decode(exercise.files.get(fw.arena))) as { endBox?: { centre: [number, number]; size: [number, number] } };
      this.endBox = arena.endBox ?? null;
    }
    if (fw.trail && dev.bot && mirror) {
      this.trail = new Trail();
      mirror.root.add(this.trail.object);
    }
    if (fw.submission) {
      this.submit = new SubmissionPanel(document, fw.submission);
      slot.append(this.submit.element);
    }
    firmware.setObserver(this);
  }

  started(files: Record<string, string>, main: string): void {
    const fw = this.exercise.parsed.manifest.firmware!;
    this.runFiles = { files: { ...files }, main };
    this.running = true;
    if (this.sim.paused) {
      this.sim.resume(); // the simulation starts with the program
      setPausedUi(false);
    }
    if (fw.submission) {
      this.sim.reset(); // a graded run starts in the start box, at t = 0
      readouts.update(this.sim, true);
      this.log.reset();
    }
    if (fw.checks) this.checker = new Task0Checker(fw.checks, files[main] ?? '');
    if (!this.auto) this.verdictShown = false;
    this.trail?.reset();
    this.reachedAt = null;
    if (this.auto) this.auto = { start: this.sim.time, until: this.sim.time + AUTO_DURATION[fw.checks!] };
  }

  sync(m: SyncMessage, _board: FirmwareBoard, sim: Sim): void {
    const uno = this.dev.uno;
    if (this.auto && uno) {
      const t = sim.time - this.auto.start;
      let held = 0;
      for (const p of AUTO_PRESSES) if (p.at <= t) held = p.held;
      uno.setHeld(held);
    }
    if (this.checker) this.checker.observe(sim.time, m.pins, uno?.held ?? 0);
    if (this.submit && this.dev.bot) this.log.sample(sim.time, this.dev.bot, m.pins, m.serial, m.mcuTime);
    if ((this.trail || (this.endBox && this.reachedAt === null)) && this.dev.bot) {
      const p = this.dev.bot.pose();
      this.trail?.add(p.x, p.y);
      const box = this.endBox;
      if (box && this.reachedAt === null && Math.abs(p.x - box.centre[0]) <= box.size[0] / 2 && Math.abs(p.y - box.centre[1]) <= box.size[1] / 2) {
        this.reachedAt = sim.time;
      }
    }
  }

  ended(): void {
    this.running = false;
    // "Check my code" stops the program that was running before its own run starts: only the end of
    // the check's own run (which has a finite end time) finishes it.
    if (this.auto && this.auto.until !== Number.POSITIVE_INFINITY) this.finishAutoCheck();
  }

  buildFailed(): void {
    if (!this.auto) return;
    this.auto = null;
    this.checks?.setChecking(null);
    this.checks?.say('Your code did not build: see BUILD OUTPUT, fix it, then check again.');
  }

  /** Each frame: repaint the panel (a few times a second) and end "Check my code" on time. */
  frame(): void {
    if (this.auto && this.sim.time >= this.auto.until) this.finishAutoCheck();
    if (this.auto && this.auto.until === Number.POSITIVE_INFINITY && performance.now() - this.autoPressed > 120_000) {
      this.auto = null;
      this.checks?.setChecking(null);
      this.checks?.say('The check could not start: is the compiler still loading? Try again.');
    }
    const now = performance.now();
    if (now - this.lastPaint < 200) return;
    this.lastPaint = now;
    if (this.checks && this.checker) {
      const items = this.checker.items();
      this.checks.show(items);
      if (this.auto) this.checks.setChecking(this.auto.until === Number.POSITIVE_INFINITY ? AUTO_DURATION[this.exercise.parsed.manifest.firmware!.checks!] : this.auto.until - this.sim.time);
      else if (this.verdictShown === false) this.checks.setLive(items.filter((i) => i.state === 'pass').length, items.length, this.running);
    }
    const goal = this.endBox
      ? this.reachedAt !== null
        ? { reached: true, text: `✓ END box reached at ${this.reachedAt.toFixed(1)} s (the grader counts ${Math.ceil(this.reachedAt - 1e-9)} s)` }
        : { reached: false, text: 'END box not reached yet in this run (reaching it is required)' }
      : undefined;
    this.submit?.setLog(this.log.duration, this.log.rows.length, this.running, goal);
  }

  private startAutoCheck(): void {
    this.auto = { start: 0, until: Number.POSITIVE_INFINITY };
    this.autoPressed = performance.now();
    this.checks?.setChecking(AUTO_DURATION[this.exercise.parsed.manifest.firmware!.checks!]);
    runFirmware();
  }

  private finishAutoCheck(): void {
    const items = this.checker?.items() ?? [];
    this.auto = null;
    this.dev.uno?.releaseAll();
    if (firmware.running) firmware.stop();
    this.checks?.show(items);
    this.checks?.setChecking(null, { passed: items.filter((i) => i.state === 'pass').length, total: items.length });
    this.verdictShown = true;
  }

  /**
   * The last run as the grading portal receives it (code + run log): for the submission API the
   * grading team adds (docs/grading-portal-handoff.md). Null when nothing was run yet.
   */
  async submission(teamId: string): Promise<Submission | null> {
    const fw = this.exercise.parsed.manifest.firmware!;
    if (!fw.submission || !this.runFiles || !this.log.rows.length) return null;
    const arena = fw.arena && this.exercise.files.has(fw.arena) ? (JSON.parse(decode(this.exercise.files.get(fw.arena))) as { name?: string }).name ?? '' : '';
    return buildSubmission({
      task: fw.submission, teamId, exercise: editors.exerciseKey ?? '', arena, main: this.runFiles.main, code: this.runFiles.files,
    }, this.log);
  }

  dispose(): void {
    if (this.auto) this.dev.uno?.releaseAll();
    this.auto = null;
    firmware.setObserver(null);
    this.trail?.dispose();
    this.checks?.element.remove();
    this.submit?.element.remove();
  }
}
