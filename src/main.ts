import { createApp, type AppAction } from "./app";
import { createBus, type NoteBus, type NoteEvent } from "./input/bus";
import { pl } from "./i18n/pl";
import {
  createLazySynth,
  createWebAudioSynth,
  type Synth,
} from "./audio/synth";
import type { HandCue } from "./hand/guide";
import { DEMO_NOTES, DEMO_SPEED } from "./demo";
import type { MidiAccessLike } from "./midi/types";
import {
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  solfegeOf,
  textColourOf,
} from "./notes/colours";
import { drawFrame, drawGame, type GameScene } from "./render/blocks";
import { scanWanted } from "./camera/scan-policy";
import { toHandFrame } from "./camera/landmarks";
import { openTracker } from "./camera/hand-tracking-client";
import type {
  FrameStamp,
  TrackingResult,
} from "./camera/hand-tracking-protocol";
import { visualCues } from "./camera/visual-cues";
import { browserDepth } from "./camera/browser-depth-client";
import type { DepthStatus } from "./camera/browser-depth-protocol";
import { depthSource } from "./camera/depth-source";
import {
  DEPTH_SOURCES,
  FLAG_KEYS,
  liveOptionsStore,
  resolveLiveOptions,
  writeQuery,
  type LiveOptions,
} from "./live-options";
import { liveOptionsView } from "./ui/live-options-view";
import {
  visionClient,
  visionUrl,
  type VisionModel,
} from "./camera/local-vision-client";
import { localVision } from "./camera/local-vision";
import { refinementQueue } from "./camera/refinement-queue";
import { parseMessage } from "./midi/parse";
import { handKey, type HandFrame } from "./camera/types";
import { fixtureFrame } from "./camera/fixture";
import { handScan } from "./hands3d/scan";
import {
  inferDepth,
  videoObservations,
  videoRaster,
  type DepthMap,
} from "./camera/depth";
import {
  depthOptions,
  depthGradient,
  depthPixels,
  depthRefresh,
  fixtureDepth,
} from "./play3d/depth-map";
import { environmentCloud } from "./world/environment-cloud";
import { board } from "./world/keys";
import type { PointCloud, Raster } from "./world/point-cloud";
import type { Camera } from "./world/camera";
import { expectedFrom, type ScorePrior } from "./tracking/score-prior";
import type { AlignedHand } from "./play3d/skeleton";
import {
  alignment,
  recorder,
  readSession,
  type Session,
  type Sample,
  type Entry,
  type Output,
  type Id,
  type Decision,
} from "./tracking/session";
import { isInput, noteRow, replay } from "./tracking/replay";
import { renderVisibility, type Report } from "./tracking/telemetry";
import {
  sessionName,
  videoName,
  videoSeconds,
  videoType,
  secondaryVideoName,
} from "./tracking/video";
import {
  captureSecondary,
  openSecondary,
  releaseStream,
  type SecondaryCapture,
} from "./tracking/secondary";
import { secondaryPanel } from "./tracking/secondary-panel";
import { summarizeSync } from "./tracking/sync";
import { syncText } from "./tracking/sync-text";
import { atRender, detector, proposed } from "./tracking/detection";
import { snapshot } from "./world/snapshot";
import {
  confident,
  defaults,
  presentation,
  type Controls,
} from "./tracking/display";
import type { createWorldView } from "./world/view";
import type { Offset } from "./world/tags";
import { guide, protocols, targetKeys, type Task } from "./tracking/protocol";
import { keyboardMap, type Pose } from "./hands3d/retarget";
import { hasKeyboard, imagePoint, type Detection } from "./camera/detect";
import { driftMonitor, moved } from "./camera/drift";
import {
  createFingerCheck,
  CameraFailure,
  type CheckView,
  type FingerCheck,
  type Source,
} from "./camera/finger-check";
import { sourceOf } from "./play3d/canvas-source";
import { gpuTimer, type TimerExtension } from "./play3d/gpu-timer";
import { VIEWPOINTS, isCloudView } from "./play3d/camera";
import { comparisonMode, handModes, type HandMode } from "./play3d/hand-mode";
import {
  SIGNAL_KEYS,
  liveSignals,
  parseSignals,
  signalController,
  type SignalKey,
} from "./signal/input-signals";
import { createPointerKeys, toNdc } from "./play3d/pointer";
import type { PlayScene } from "./play3d/scene";
import { createStage, type StageView } from "./play3d/stage";
import { createLoop, type Loop, type Surface } from "./render/loop";
import type { LivePipeline } from "./signal/pipeline";
import { createComputerKeys } from "./ui/computer-keys";
import {
  connectKeyboard,
  createKeyboardInput,
  keyModels,
  keyboardShown,
  type KeyboardInput,
  type KeyboardView,
  type KeyModel,
  type Mark,
} from "./ui/keyboard";
import { isMonitorShortcut, type MonitorView } from "./ui/monitor-panel";
import { loadSongs } from "./songs/load";
import type { Song } from "./songs/types";
import { loadOptions, type FingeringMethod, type Mode } from "./settings";
import type {
  Choice,
  HomeForm,
  MidiForm,
  KeyboardSwitch,
  SpeedSlider,
  TreeForm,
  View,
} from "./ui/views";

const TICK_MS = 50;
let mapping = keyboardMap(null, null);
const query = new URLSearchParams(location.search);
const hands = comparisonMode(query);
const fast = query.get("latency") === "fast";
let instant: LivePipeline | undefined;
const offline = query.get("offline") === "1";
const compareModels = offline || query.get("debug") === "1";
if (
  compareModels &&
  !fast &&
  !query.has("cloud") &&
  hands &&
  hands !== "procedural"
)
  query.set("cloud", "local");
const { debug, visible: depthVisible } = depthOptions(query);
const initialView = VIEWPOINTS.find((name) => name === query.get("view"));
const cloudMode = fast ? null : query.get("cloud");
const demoCloud = cloudMode === "fixture";
const synthetic = demoCloud || query.get("hands") === "fixture";
const loopback = ["localhost", "127.0.0.1"].includes(location.hostname);
let localCloud = cloudMode === "local" && loopback;
const parsedSignals = parseSignals(query);
const browserOnly = fast || !(synthetic || localCloud || parsedSignals.panel);
let handMode: HandMode = browserOnly ? "procedural" : (hands ?? "cloud");
const signals = signalController(
  browserOnly ? liveSignals(parsedSignals.signals) : parsedSignals.signals,
);
const cues = visualCues(signals.isOn);
const report: Report = (sample) => {
  if (log.active()) log.add(sample);
};
const vision = localVision(visionClient({ origin: visionUrl(query), report }));
if (localCloud && handMode === "mano") signals.set("wilorModel", true);
vision.sync(signals.state());
const refinement = refinementQueue(vision, undefined, {
  report,
  handMode: () => handMode,
});
const anatomy = handScan();
const liveOptions = liveOptionsStore(
  resolveLiveOptions(query, localStorage, fast),
  localStorage,
  (options) => {
    const next = writeQuery(new URLSearchParams(location.search), options);
    history.replaceState(
      history.state,
      "",
      `${location.pathname}?${next.toString()}${location.hash}`,
    );
  },
);
let depthStatus: DepthStatus = { state: "idle" };
const depthStatusListeners = new Set<() => void>();
function setDepthStatus(status: DepthStatus) {
  depthStatus = status;
  for (const listener of depthStatusListeners) listener();
}
const liveDepth = depthSource({
  source: () => liveOptions.get().depthSource,
  local: loopback
    ? inferDepth
    : () => Promise.reject(new Error("Local depth unavailable")),
  browser: (status, source) => browserDepth(status, source),
  report: setDepthStatus,
});
const instantDepth = () =>
  browserOnly && liveOptions.get().depthSource !== "off";
const instantFilter = () => browserOnly && liveOptions.get().pointFilter;

function makeObservations(
  infer?: Parameters<typeof videoObservations>[0],
  debugFlag?: boolean,
  mode?: Parameters<typeof videoObservations>[3],
) {
  const next = videoObservations(
    infer,
    debugFlag,
    undefined,
    mode,
    anatomy,
    refinement,
    report,
    instantFilter,
  );
  next.setActive(signals.isOn("depthModel"));
  return next;
}
let observations = makeObservations(undefined, undefined, depthRefresh(query));
signals.subscribe((state) => {
  observations.setActive(state.depthModel);
  vision.sync(state);
});
let depthChoice = liveOptions.get().depthSource;
function syncLiveOptions(options: LiveOptions) {
  if (options.depthSource !== depthChoice) {
    depthChoice = options.depthSource;
    liveDepth.release();
    observations.reset();
    setDepthStatus({ state: "idle" });
  }
  if (browserOnly) signals.set("depthModel", options.depthSource !== "off");
}
liveOptions.subscribe(syncLiveOptions);
syncLiveOptions(liveOptions.get());
let roomShot: { raster: Raster; camera: Camera | undefined } | undefined;
let roomBackground: PointCloud | undefined;
const trackKey = "klawe-melodie.track";
let cameraFound = false;
type Lab = "live" | "free" | "review" | null;
let lab: Lab = null;
let liveTargets: number[] = [];
const reviewed = new Set<number>();
let highlight: (pitches: number[]) => void;
let cameraStream: MediaStream | undefined;
let liveVideo: HTMLVideoElement | undefined;
let attachVideo: ((stream: MediaStream) => void) | undefined;
let cameraReady: ((available: boolean) => void) | undefined;
const trackHands = () =>
  lab !== null ||
  synthetic ||
  (cameraFound && localStorage.getItem(trackKey) !== "false");
const CAROL_TONES = 4;
const teacherKey = "klawe-melodie.teacher";
let settingsOpen = false;
let teacher = localStorage.getItem(teacherKey) !== "false";
const opacityKey = "klawe-melodie.handOpacity";
const savedOpacity = Number(localStorage.getItem(opacityKey));
let opacity = savedOpacity >= 25 && savedOpacity <= 100 ? savedOpacity : 100;
let latest: HandFrame | null = null;
Object.assign(window, { __handFrame: () => latest });

function makeSquare(midi: number): HTMLElement {
  const square = document.createElement("div");
  square.className = "square";
  square.dataset["midi"] = String(midi);
  square.style.cssText = `background:${colourOf(midi)};color:${textColourOf(midi)}`;
  square.setAttribute("aria-label", pl.colourSquareLabel);
  square.textContent = solfegeOf(midi);
  return square;
}

function liveOptionsStrip(): HTMLElement {
  const strip = document.createElement("details");
  strip.className = "live-options";
  strip.dataset["id"] = "live-options";
  const summary = document.createElement("summary");
  const body = document.createElement("div");
  const label = document.createElement("label");
  const caption = document.createElement("span");
  const select = document.createElement("select");
  select.dataset["id"] = "depth-source";
  label.append(caption, select);
  const buttons = FLAG_KEYS.map((key) => {
    const button = makeText("button", `live-${key}`, "");
    button.addEventListener("click", () => {
      liveOptions.toggle(key);
    });
    return { key, button };
  });
  const status = makeText("p", "depth-status", "");
  status.setAttribute("role", "status");
  select.addEventListener("change", () => {
    const choice = DEPTH_SOURCES.find((value) => value === select.value);
    if (choice) liveOptions.set({ depthSource: choice });
  });
  body.append(label, ...buttons.map(({ button }) => button), status);
  strip.append(summary, body);
  function render() {
    const view = liveOptionsView(liveOptions.get(), depthStatus);
    summary.textContent = view.title;
    caption.textContent = view.source.label;
    select.replaceChildren(
      ...view.source.choices.map(
        ({ value, label: text }) => new Option(text, value),
      ),
    );
    select.value = view.source.value;
    for (const { key, button } of buttons) {
      const toggle = view.toggles.find((item) => item.key === key);
      button.textContent = `${toggle?.label ?? ""}: ${toggle?.state ?? ""}`;
      button.setAttribute("aria-pressed", String(toggle?.on ?? false));
    }
    status.textContent = view.status;
  }
  liveOptions.subscribe(render);
  depthStatusListeners.add(render);
  render();
  return strip;
}

function makeText(tag: string, id: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.dataset["id"] = id;
  element.textContent = text;
  return element;
}

function makeSquares(): HTMLElement {
  const row = document.createElement("div");
  row.className = "squares";
  row.replaceChildren(...WHITE_KEYS_FROM_MIDDLE_C.map(makeSquare));
  return row;
}

function canvasSurface(canvas: HTMLCanvasElement): Surface {
  return {
    cssSize: () => ({
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    }),
    pixelRatio: () => window.devicePixelRatio,
    resize: (pixels) => {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
    },
  };
}

function startDemo(canvas: HTMLCanvasElement, root: HTMLElement): void {
  const context = canvas.getContext("2d");
  if (context === null) return;
  const startMs = performance.now();
  const scene = { notes: DEMO_NOTES, startMs, speed: DEMO_SPEED, hints: true };
  const loop: Loop = createLoop({
    surface: canvasSurface(canvas),
    clock: { now: () => performance.now() },
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => {
      cancelAnimationFrame(id);
    },
    draw: (frame) => {
      drawFrame(context, frame, scene);
    },
  });
  canvas.addEventListener(
    "click",
    () => {
      loop.stop();
      canvas.hidden = true;
      root.hidden = false;
    },
    { once: true },
  );
  root.hidden = true;
  canvas.hidden = false;
  loop.start();
}

interface GameStage {
  show: (on: boolean) => void;
}

function buildGameStage(
  canvas: HTMLCanvasElement,
  sceneAt: (nowMs: number) => GameScene | null,
): GameStage {
  const context = canvas.getContext("2d");
  if (context === null) return { show: () => undefined };
  const loop: Loop = createLoop({
    surface: canvasSurface(canvas),
    clock: { now: () => performance.now() },
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => {
      cancelAnimationFrame(id);
    },
    draw: (frame) => {
      const scene = sceneAt(frame.nowMs);
      if (scene !== null) drawGame(context, frame, scene);
    },
  });
  let shown = false;
  return {
    show: (on) => {
      if (on === shown) return;
      shown = on;
      canvas.hidden = !on;
      if (on) loop.start();
      else loop.stop();
    },
  };
}

interface HandStage {
  show: (on: boolean) => void;
  setCue: (cue: HandCue | null) => void;
  mark: KeyboardView["mark"];
}

function exposeForTests(
  scene: Pick<PlayScene, "bars" | "hand" | "pads" | "keys">,
): void {
  const hooks = {
    __playBars: scene.bars,
    __playHand: scene.hand,
    __playPads: scene.pads,
    __playKeyAngle: (pitch: number) => scene.keys.get(pitch)?.rotation.x,
  };
  for (const [name, value] of Object.entries(hooks)) {
    Object.defineProperty(window, name, { value, configurable: true });
  }
}

function signalPanel(
  toolbar: HTMLElement,
  overlays: HTMLElement,
  open: boolean,
) {
  const ui = pl.signals;
  const toggle = makeText("button", "signals-toggle", ui.panel);
  const group = document.createElement("div");
  group.className = "signals";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", ui.label);
  const buttons = new Map<SignalKey, HTMLElement>();
  const badges = new Map<VisionModel, HTMLElement>();
  for (const key of SIGNAL_KEYS) {
    const item = ui.items[key];
    const button = makeText("button", `signal-${key}`, item.label);
    button.dataset["signal"] = key;
    button.title = item.detail;
    button.addEventListener("click", () => {
      signals.toggle(key);
    });
    buttons.set(key, button);
    if (key === "mirageModel" || key === "wilorModel") {
      const model: VisionModel = key === "mirageModel" ? "mirage" : "wilor";
      const badge = makeText("span", "signal-status", "");
      badge.dataset["signalStatus"] = key;
      badges.set(model, badge);
      const wrap = document.createElement("span");
      wrap.className = "signal-item";
      wrap.append(button, badge);
      group.append(wrap);
    } else group.append(button);
  }
  function show(on: boolean) {
    toggle.setAttribute("aria-pressed", String(on));
    toggle.setAttribute("aria-expanded", String(on));
    group.hidden = !on;
  }
  function sync() {
    for (const [key, button] of buttons)
      button.setAttribute("aria-pressed", String(signals.isOn(key)));
    for (const [model, badge] of badges) {
      const status = vision.status(model);
      badge.dataset["state"] = status;
      badge.textContent = ui.status[status];
    }
  }
  toggle.addEventListener("click", () => {
    show(group.hidden !== false);
  });
  signals.subscribe(sync);
  vision.subscribe(sync);
  sync();
  show(open);
  overlays.append(toggle);
  toolbar.append(group);
}

function refreshControl() {
  const ui = pl.play3d;
  const group = document.createElement("div");
  group.className = "depth-refresh";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", ui.depthRefresh);
  group.append(makeText("span", "refresh-label", ui.depthRefresh));
  const options = (["auto", "full"] as const).map((mode) => {
    const button = makeText("button", `refresh-${mode}`, ui.refresh[mode]);
    button.addEventListener("click", () => {
      observations.setRefreshMode(mode);
      update();
    });
    group.append(button);
    return { button, mode };
  });
  function update() {
    const active = observations.refreshMode();
    for (const { button, mode } of options)
      button.setAttribute("aria-pressed", String(active === mode));
  }
  update();
  return group;
}

function depthRegion(map: DepthMap) {
  const roi = map.roi;
  return roi && observations.refreshMode() === "auto"
    ? pl.play3d.depthRegion(Math.round(100 * roi.width * roi.height))
    : pl.play3d.refresh.full;
}

function handStatus(toolbar: HTMLElement) {
  const ui = pl.play3d;
  const pill = document.createElement("div");
  pill.className = "hand-status";
  pill.setAttribute("role", "group");
  pill.setAttribute("aria-label", ui.handStatus);
  const depth = makeText("span", "hand-depth", ui.noDepth);
  const fit = makeText("span", "hand-fit", ui.outside);
  const scan = makeText("span", "hand-scan", ui.scanning);
  const rescan = makeText("button", "rescan", ui.rescan);
  rescan.addEventListener("click", () => {
    observations.rescan();
    scan.textContent = ui.scanning;
  });
  pill.append(depth, fit, scan, rescan);
  toolbar.append(pill);
  function set(element: HTMLElement, value: string) {
    if (element.textContent !== value) element.textContent = value;
  }
  return (realistic: boolean, map?: DepthMap, output?: Output) => {
    pill.hidden = !realistic;
    if (!realistic) return;
    const hands = output?.hands ?? [];
    set(depth, map ? ui.depthRate(depthRegion(map), map.hz ?? 0) : ui.noDepth);
    set(
      fit,
      !hands.length
        ? ui.outside
        : hands.every((h) => h.cloudAnchored)
          ? ui.cloudHand
          : ui.estimatedHand,
    );
    set(scan, observations.scanning() ? ui.scanning : ui.scanLocked);
  };
}

function depthPanel(container: HTMLElement, toolbar: HTMLElement) {
  const ui = pl.play3d;
  const preview = () => synthetic || !localCloud;
  const button = makeText("button", "depth", ui.depth);
  const panel = document.createElement("figure");
  panel.className = "depth-map";
  const caption = makeText("figcaption", "depth-model", ui.depthModel);
  const status = makeText(
    "p",
    "depth-status",
    localCloud || synthetic ? ui.depthWaiting : ui.depthSetup,
  );
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", ui.depth);
  const context = canvas.getContext("2d");
  const legend = document.createElement("div");
  const scale = document.createElement("span");
  scale.style.background = depthGradient;
  legend.append(ui.depthFar, scale, ui.depthNear);
  panel.append(caption, status);
  toolbar.append(button);
  let previous: DepthMap | undefined;
  let previousMode = observations.refreshMode();
  let example: DepthMap | undefined;
  let loading = false;
  function show(on: boolean) {
    button.setAttribute("aria-pressed", String(on));
    if (!on) {
      panel.remove();
      return;
    }
    container.append(panel);
    if (!preview() || example || loading) return;
    loading = true;
    void fixtureDepth()
      .then((map) => {
        example = map;
      })
      .catch(() => {
        status.textContent = ui.depthUnavailable;
      })
      .finally(() => {
        loading = false;
      });
  }
  button.addEventListener("click", () => {
    show(!panel.isConnected);
  });
  show(!fast && depthVisible);
  return (live: DepthMap | undefined, enabled: boolean, realistic: boolean) => {
    button.hidden = !debug && !realistic;
    button.toggleAttribute("disabled", !enabled);
    panel.hidden = !enabled || button.hidden;
    observations.setPreview(!panel.hidden && panel.isConnected);
    if (panel.hidden || !panel.isConnected || !context) return;
    const map = preview() ? example : live;
    const mode = observations.refreshMode();
    if (previous === map && previousMode === mode) return;
    previous = map;
    previousMode = mode;
    if (!map) {
      caption.textContent = ui.depthModel;
      panel.replaceChildren(caption, status);
      return;
    }
    if (!canvas.isConnected) {
      canvas.width = map.width;
      canvas.height = map.height;
      panel.replaceChildren(caption, canvas, legend);
    }
    caption.textContent = `${ui.depthModel} · ${preview() ? ui.depthExample : ui.depthLive} · ${depthRegion(map)}`;
    context.putImageData(
      new ImageData(depthPixels(map, mode), map.width, map.height),
      0,
      0,
    );
  };
}

async function loadPlayView(
  container: HTMLElement,
  input: KeyboardInput,
  sceneAt: (nowMs: number) => GameScene | null,
  cue: () => HandCue | null,
  onLost: () => void,
): Promise<StageView | null> {
  try {
    const three = await import("three");
    const { RoomEnvironment } =
      await import("three/examples/jsm/environments/RoomEnvironment.js");
    const { createPlayScene } = await import("./play3d/scene");
    const { cappedPixelRatio, createPlayView } = await import("./play3d/view");
    const renderer = new three.WebGLRenderer({ antialias: true });
    const ratio = () => cappedPixelRatio(window.devicePixelRatio, fast);
    renderer.setPixelRatio(ratio());
    renderer.toneMapping = three.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = three.PCFShadowMap;
    const scene = createPlayScene({
      fast,
      makeCanvas: () => sourceOf(document.createElement("canvas")),
    });
    if (initialView) scene.setViewpoint(initialView);
    const gl = renderer.getContext();
    const timer =
      gl instanceof WebGL2RenderingContext
        ? gpuTimer(
            gl,
            gl.getExtension(
              "EXT_disjoint_timer_query_webgl2",
            ) as TimerExtension | null,
          )
        : undefined;
    let finishQuery: ReturnType<ReturnType<typeof gpuTimer>["begin"]>;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (
      info &&
      /swiftshader|llvmpipe/i.test(
        String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
      )
    ) {
      for (const light of scene.scene.children)
        if (light instanceof three.DirectionalLight)
          light.shadow.mapSize.set(512, 512);
    }
    exposeForTests(scene);
    const { loadPair } = await import("./hands3d/rig");
    const { setVideoSkinTint } = await import("./hands3d/skin");
    const rigs: Awaited<ReturnType<typeof loadPair>> = [];
    let loading: Promise<void> | undefined;
    function ensureRigs() {
      loading ??= loadPair()
        .then((pair) => {
          for (const rig of pair) {
            rig.root.visible = false;
            rig.onFade(scene.opacity.add(rig.root));
            scene.handModels.add(rig.root);
            rigs.push(rig);
          }
        })
        .catch((error: unknown) => {
          console.error("Hand models unavailable", error);
        });
      return loading;
    }
    if (!localCloud || handMode === "procedural") await ensureRigs();
    const { completionLayer } = await import("./play3d/cloud");
    const { liveHands } = await import("./play3d/live-hands");
    const { manoProfiles } = await import("./hands3d/mano-profile");
    refinement.attach(manoProfiles());
    const tracked = liveHands();
    let epoch = refinement.epoch();
    scene.scene.add(tracked.group);
    const { cloudFixture } = await import("./play3d/cloud-fixture");
    const layer = scene.cloud;
    const generated = completionLayer(debug);
    scene.scene.add(generated.points);
    const { rgbMeshLayer } = await import("./play3d/rgb-mesh");
    let rgbMesh: ReturnType<typeof rgbMeshLayer> | undefined;
    function meshLayer() {
      if (rgbMesh || !liveVideo) return rgbMesh;
      const color = new three.VideoTexture(liveVideo);
      color.colorSpace = three.SRGBColorSpace;
      rgbMesh = rgbMeshLayer(color);
      scene.scene.add(rgbMesh.mesh);
      return rgbMesh;
    }
    const fixtureEnvironment = environmentCloud();
    let fixture: PointCloud | undefined;
    let sampled: AlignedHand[] = [];
    let sampledKeys = "";
    let complete = query.get("complete") === "1";
    let cloudVisible =
      demoCloud ||
      localCloud ||
      (synthetic && complete) ||
      isCloudView(scene.viewpoint());
    let poses: Pose[] = [];
    const { handPipeline, livePipeline } = await import("./signal/pipeline");
    instant ??= livePipeline(() => ({
      oneEuro: liveOptions.get().oneEuro,
      predict: liveOptions.get().prediction,
    }));
    const { createReplay3d } = await import("./play3d/replay3d");
    const calm = handPipeline(
      () => signals.isOn("midiPhysics"),
      cues.depression,
      !synthetic,
    );
    const replay3d = createReplay3d((pitch, on) => {
      scene.mark(pitch, "pressed", on);
    });
    const { GUIDE_Z, teacherCommand } = await import("./play3d/hand");
    let pendingRender: Extract<Sample, { kind: "render" }> | undefined;
    Object.assign(window, {
      __cloudPoints: () =>
        layer.points.visible
          ? layer.points.geometry.getAttribute("position").count
          : 0,
      __generatedPoints: () =>
        generated.points.visible
          ? generated.points.geometry.getAttribute("position").count
          : 0,
      __roomVisible: () => scene.roomLayer.group.visible,
      __replay3d: replay3d,
      __skinOpacity: () =>
        rigs.map(({ root }) => {
          const skin = root.getObjectByProperty("isSkinnedMesh", true);
          return skin instanceof three.Mesh &&
            skin.material instanceof three.Material
            ? skin.material.opacity
            : null;
        }),
      __trackedHands: () => {
        const guide = scene.hand();
        const ghost = {
          visible: true,
          side: guide.hand ?? "R",
          state: "ghost",
          finger: guide.finger,
          position: { x: guide.x, y: 0, z: GUIDE_Z },
        };
        return guide.visible && !container.hidden ? [...poses, ghost] : poses;
      },
    });
    function updateCloud(cloud: PointCloud | undefined) {
      const realistic = scene.viewpoint() === "realistic";
      const shown = cloudVisible && signals.isOn("depthModel");
      const visible = rigs.filter((rig) => rig.root.visible);
      const hands =
        realistic || (shown && (synthetic || complete))
          ? visible.map((rig) => ({
              side: rig.side,
              joints: rig.landmarks(),
            }))
          : [];
      scene.skeleton.update(realistic ? hands : []);
      const pressed =
        shown && (synthetic || complete)
          ? [...scene.keys]
              .filter(([, mesh]) => mesh.rotation.x > 0)
              .map(([pitch]) => pitch)
          : [];
      const keys = () => board(new Map(pressed.map((pitch) => [pitch, 1])));
      if (synthetic && shown) {
        const moved = hands.some((hand, i) =>
          hand.joints.some((point, j) => {
            const last = sampled[i]?.joints[j];
            return !last || point.distanceTo(last) > 0.1;
          }),
        );
        if (
          !fixture ||
          moved ||
          hands.length !== sampled.length ||
          pressed.join() !== sampledKeys
        ) {
          if (pressed.join() !== sampledKeys) fixtureEnvironment.reset();
          fixture = cloudFixture(
            visible.map((rig) => rig.root),
            keys(),
            fixtureEnvironment,
          );
          sampled = hands;
          sampledKeys = pressed.join();
        }
        cloud = fixture;
      }
      roomBackground = cloud;
      layer.update(shown ? cloud : undefined, shown);
      generated.update(
        shown && complete ? cloud : undefined,
        hands,
        shown && complete ? keys() : [],
      );
    }
    function showInstant(source: Output | undefined, now: number) {
      if (!instant) return;
      const { output, visibility, ...timing } = instant.display(
        source,
        log.time(now),
      );
      const start = performance.now();
      const pads = rigs.flatMap((rig) =>
        rig.apply(output, { trace: true, visibility: visibility[rig.side] }),
      );
      scene.setContacts(pads, visibility, opacity);
      const meshUpdateMs = performance.now() - start;
      poses = rigs.map(({ side, root, directions }) => {
        const { x, y, z } = root.position;
        const hand = output?.hands.find((h) => h.side === side);
        return {
          side,
          position: { x, y, z },
          finger: null,
          key: null,
          weight: visibility[side],
          yaw: root.rotation.y,
          roll: root.rotation.z,
          visible: root.visible,
          state: root.visible ? "tracked" : "rest",
          trackingState: hand?.state ?? "lost",
          get bones() {
            return directions();
          },
        };
      });
      if (!log.active() && !observe) return;
      pendingRender = {
        kind: "render",
        t: log.time(now),
        pads,
        poses: log.active() ? poses.map((pose) => ({ ...pose })) : [],
        ...timing,
        meshUpdateMs,
        ...renderVisibility(poses, source?.hands, opacity > 0),
        trackId: output?.hands.map(handKey).join(";"),
        profileVersion: anatomy.scanning() ? "default" : "locked",
      };
    }
    let instantCloudShown = false;
    function showInstantCloud(now: number) {
      const options = liveOptions.get();
      const wanted = instantDepth() && options.pointCloud;
      const meshed = instantDepth() && options.rgbMesh;
      const source = atRender(displayed, log.time(now) - displayOffset);
      const camera = source?.registered ? source.camera : undefined;
      const cloud =
        wanted || meshed ? observations.read(camera, now) : undefined;
      if (meshed || rgbMesh)
        meshLayer()?.update({
          camera,
          cloud,
          visible: meshed,
          filter: options.pointFilter,
        });
      if (!wanted) {
        if (instantCloudShown) updateCloud(undefined);
        instantCloudShown = false;
        return;
      }
      instantCloudShown = true;
      updateCloud(cloud);
    }
    function updateHands(now: number) {
      scene.opacity.set(opacity);
      const upcoming = cue();
      scorePrior = upcoming ? [expectedFrom(upcoming)] : undefined;
      const live = !replay3d.active() && !playbackOutput && lab !== "review";
      const measured = live && (!synthetic || fast);
      tracked.group.visible = false;
      if (!(measured && !localCloud && trackHands()))
        rgbMesh?.update({ visible: false, filter: false });
      if (measured && !localCloud && trackHands()) {
        showInstant(displayed, now);
        showInstantCloud(now);
        return;
      }
      updateComparison();
      const depthOn = signals.isOn("depthModel");
      const realistic = scene.viewpoint() === "realistic";
      const map = live && depthOn ? observations.depth(now) : undefined;
      updateDepth(map, depthOn, realistic);
      if (!trackHands() && !replay3d.active()) {
        updateStatus(realistic, map);
        poses = [];
        scene.setContacts([], { L: 0, R: 0 }, opacity);
        calm.reset();
        tracked.reset();
        layer.update(undefined, false);
        generated.update(undefined, [], []);
        scene.skeleton.update([]);
        showStatus("camera");
        if (log.active())
          publish({
            kind: "render",
            t: log.time(now),
            pads: [],
            poses,
            visibilityReason: "disabled",
          });
        return;
      }
      const source =
        lab === "review"
          ? playbackOutput
          : (playbackOutput ??
            atRender(displayed, log.time(now) - displayOffset));
      const camera = live && source?.registered ? source.camera : undefined;
      const cloud = observations.read(camera, now);
      const output = replay3d.active()
        ? replay3d.output()
        : live
          ? observations.align(source, now)
          : source;
      const smooth = calm.update(
        output,
        replay3d.active() ? replay3d.time() : now,
      );
      updateStatus(realistic, map, smooth.output);
      if (measured) {
        for (const rig of rigs) rig.root.visible = false;
        const state = observations.status(camera, now);
        if (epoch !== refinement.epoch()) {
          tracked.reset();
          epoch = refinement.epoch();
        }
        tracked.group.visible = cloudVisible;
        const projected = tracked.update(smooth, opacity, {
          mode: handMode,
          patches: refinement.read(now)?.hands,
          profile: refinement.profiles.read,
        });
        if (handMode === "procedural" && projected) {
          for (const rig of rigs) {
            if (rig.root.parent !== tracked.group) tracked.group.add(rig.root);
            const hand = projected.hands.find((h) => h.side === rig.side);
            rig.apply(projected, {
              trace: true,
              visibility: hand
                ? smooth.visibility[rig.side] * smooth.fade(hand)
                : 0,
            });
            setVideoSkinTint(rig.root, observations.color(hand?.playerId));
          }
        }
        scene.setContacts([], smooth.visibility, opacity);
        updateCloud(cloud);
        layer.points.material.depthTest = true;
        showStatus(state);
        poses = tracked.poses({ ...smooth, output: projected });
        if (log.active() || observe) {
          const pads = (projected?.hands ?? []).flatMap((h) =>
            h.tips.map((t) => ({
              side: t.side,
              finger: t.finger,
              ...t.measured,
            })),
          );
          publish({
            kind: "render",
            t: log.time(now),
            pads,
            ...renderVisibility(
              poses,
              output?.hands,
              cloudVisible && opacity > 0,
              state === "ready",
            ),
            poses: log.active() ? poses : [],
          });
        }
        return;
      }
      for (const rig of rigs)
        if (rig.root.parent !== scene.handModels)
          scene.handModels.add(rig.root);
      const pads = rigs.flatMap((rig) =>
        rig.apply(smooth.output, {
          visibility: smooth.visibility[rig.side],
          fusion: smooth.fusion,
        }),
      );
      scene.setContacts(pads, smooth.visibility, opacity);
      for (const rig of rigs)
        setVideoSkinTint(
          rig.root,
          live
            ? observations.color(
                smooth.output?.hands.find((h) => h.side === rig.side)?.playerId,
              )
            : undefined,
        );
      updateCloud(cloud);
      showStatus(observations.status(camera, now));
      poses = rigs.map(({ side, root, directions }) => {
        const press = output?.held.findLast((d) => d.chosen?.side === side);
        const { x, y, z } = root.position;
        return {
          side,
          position: { x, y, z },
          finger: press?.chosen?.finger ?? null,
          key: press?.contact?.x ?? null,
          weight: root.visible ? smooth.visibility[side] : 0,
          yaw: root.rotation.y,
          roll: root.rotation.z,
          get bones() {
            return directions();
          },
          visible: root.visible,
          state: root.visible ? "tracked" : "rest",
          trackingState:
            smooth.output?.hands.find((h) => h.side === side)?.state ?? "lost",
        };
      });
      if (lab !== "review" && !playbackOutput && (log.active() || observe))
        publish({
          kind: "render",
          t: log.time(now),
          pads,
          ...renderVisibility(poses, output?.hands),
          poses: log.active() ? poses.map((p) => ({ ...p })) : [],
        });
    }
    function showTeacher() {
      const guide = scene.hand();
      const next = cue();
      if (!guide.visible || !next) {
        if (poses.length === 0) for (const rig of rigs) rig.apply(undefined);
        return;
      }
      const { output, fusion } = teacherCommand(guide, next.pitch);
      for (const rig of rigs) {
        setVideoSkinTint(rig.root, undefined);
        rig.apply(output, { fusion, visibility: 0.78 });
      }
    }
    const environment = new three.PMREMGenerator(renderer);
    scene.scene.environment = environment.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    scene.scene.environmentIntensity = 0.28;
    environment.dispose();
    const canvas = renderer.domElement;
    canvas.setAttribute("aria-label", pl.play3d.label);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      onLost();
    });
    container.replaceChildren(canvas);
    const view = createPlayView({
      scene,
      fast,
      registeredCamera: () =>
        displayed?.registered ? displayed.camera : undefined,
      beforeRender: () => {
        showTeacher();
        finishQuery =
          pendingRender && log.active() ? timer?.begin() : undefined;
      },
      afterRender: () => {
        if (!pendingRender) return;
        const entry = log.add({ ...pendingRender, renderSubmitMs: log.time() });
        if (entry.kind === "render") finishQuery?.(entry);
        observe?.(entry);
        pendingRender = undefined;
      },
      sceneAt: (now) => {
        updateHands(now);
        return sceneAt(now);
      },
      cue: () =>
        teacher &&
        !localCloud &&
        (synthetic || !trackHands()) &&
        !lab &&
        !(observe && trackHands()) &&
        !poses.some((p) => p.visible)
          ? cue()
          : null,
      renderer,
      controls: {
        update: () => {
          orbit.update();
        },
      },
      surface: {
        cssSize: () => ({
          width: container.clientWidth,
          height: container.clientHeight,
        }),
        pixelRatio: ratio,
        resize: () => {
          renderer.setSize(
            container.clientWidth,
            container.clientHeight,
            false,
          );
        },
      },
      clock: { now: () => performance.now() },
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (id) => {
        cancelAnimationFrame(id);
      },
    });
    const pointer = createPointerKeys({ pick: view.pick, input });
    const { createOrbit } = await import("./play3d/orbit");
    for (const pitch of liveTargets) scene.mark(pitch, "target", true);
    for (const pitch of reviewed) scene.mark(pitch, "pressed", true);
    const buttons = new Map<string, HTMLElement>();
    const showPressed = (active: string): void => {
      for (const [name, button] of buttons)
        button.setAttribute("aria-pressed", String(name === active));
    };
    const orbit = createOrbit({
      camera: scene.camera,
      element: canvas,
      scene,
      onFree: () => {
        showPressed("free");
      },
      onDrag: pointer.releaseAll,
    });
    const toolbar = document.createElement("div");
    toolbar.className = "viewpoints";
    toolbar.setAttribute("role", "toolbar");
    toolbar.setAttribute("aria-label", pl.play3d.viewpointsLabel);
    const presets = document.createElement("div");
    const overlays = document.createElement("div");
    const rooms = document.createElement("div");
    toolbar.append(presets, overlays, rooms);
    const cloudButton = makeText("button", "cloud", pl.play3d.cloud);
    const completion = makeText("button", "complete", pl.play3d.complete);
    const roomBuild = makeText("button", "room-build", pl.play3d.room.build);
    const roomNote = makeText("p", "room-note", "");
    roomNote.setAttribute("role", "status");
    const hint = makeText("p", "orbit-hint", pl.play3d.orbitHint);
    const status = makeText("p", "cloud-status", "");
    status.setAttribute("role", "status");
    const available = localCloud || synthetic;
    function showStatus(
      state: ReturnType<typeof observations.status> | "camera",
    ) {
      const messages = pl.play3d.cloudStatus;
      let message = "";
      if (cloudVisible && (!layer.points.visible || localCloud)) {
        if (synthetic) message = messages.fixture;
        else if (!localCloud)
          message = cloudMode === "local" ? messages.local : messages.setup;
        else if (state !== "ready") message = messages[state];
      }
      if (message !== status.textContent) status.textContent = message;
    }
    function showCloud(on: boolean) {
      cloudVisible = on;
      cloudButton.setAttribute("aria-pressed", String(on));
      completion.setAttribute("aria-pressed", String(complete && on));
      hint.textContent =
        debug && complete && on ? pl.play3d.generated : pl.play3d.orbitHint;
    }
    const comparison = document.createElement("div");
    const progress = makeText("p", "refinement", "");
    const meshStatus = makeText("p", "wilor-status", "");
    meshStatus.setAttribute("role", "status");
    comparison.setAttribute("role", "group");
    comparison.setAttribute("aria-label", pl.play3d.representation);
    if (!fast && !synthetic && loopback && (!browserOnly || hands))
      toolbar.append(comparison, progress, meshStatus);
    const handOptions = handModes.map((mode) => {
      const button = makeText("button", `hands-${mode}`, pl.play3d.hands[mode]);
      button.addEventListener("click", () => {
        if (browserOnly) return;
        handMode = mode;
        localCloud = true;
        signals.set("depthModel", true);
        if (mode === "mano") signals.set("wilorModel", true);
        if (mode === "procedural") void ensureRigs();
        showCloud(true);
        updateComparison();
      });
      if (browserOnly && mode !== "procedural")
        button.toggleAttribute("disabled", true);
      comparison.append(button);
      return { button, mode };
    });
    function updateComparison() {
      if (!comparison.isConnected) return;
      for (const { button, mode } of handOptions) {
        const active = String(
          (localCloud || mode === "procedural") && handMode === mode,
        );
        if (button.getAttribute("aria-pressed") !== active)
          button.setAttribute("aria-pressed", active);
      }
      const { scene, hand, model } = refinement.progress();
      const label = localCloud ? pl.play3d.refining(scene, hand, model) : "";
      if (progress.textContent !== label) progress.textContent = label;
      const state = vision.status("wilor");
      const message =
        !localCloud || handMode !== "mano"
          ? ""
          : state === "offline" || state === "off"
            ? pl.play3d.wilorOffline
            : model === 0
              ? pl.play3d.wilorWaiting
              : "";
      if (meshStatus.textContent !== message) meshStatus.textContent = message;
    }
    for (const name of VIEWPOINTS) {
      const button = makeText(
        "button",
        `viewpoint-${name}`,
        pl.play3d.viewpoints[name],
      );
      button.addEventListener("click", () => {
        orbit.applyPreset(
          name,
          canvas.clientWidth / Math.max(canvas.clientHeight, 1),
        );
        if (isCloudView(name)) showCloud(true);
        showPressed(name);
      });
      buttons.set(name, button);
      presets.append(button);
    }
    cloudButton.addEventListener("click", () => {
      showCloud(!cloudVisible);
      if (browserOnly) liveOptions.set({ pointCloud: cloudVisible });
    });
    function syncInstantCloud(options: LiveOptions) {
      if (browserOnly)
        showCloud(options.pointCloud && options.depthSource !== "off");
    }
    liveOptions.subscribe(syncInstantCloud);
    if (instantDepth()) syncInstantCloud(liveOptions.get());
    overlays.append(cloudButton);
    if (available && debug) {
      completion.addEventListener("click", () => {
        complete = !cloudVisible || !complete;
        showCloud(true);
      });
      overlays.append(completion);
    }
    const { createRoomControl, MAX_SHOTS, MIN_SHOTS, roomMode, roomModes } =
      await import("./play3d/room-control");
    const { buildFastRoom } = await import("./play3d/room-layer");
    const { currentShot, worldOutcome } = await import("./play3d/room-outcome");
    const { outpaintBorder } = await import("./camera/room-outpaint");
    const {
      checkRoomHealth,
      requestMultiviewRoom,
      requestSharpRoom,
      roomServerUrl,
    } = await import("./camera/room-world");
    const roomServer = roomServerUrl(query);
    const roomLabels = {
      off: pl.play3d.room.off,
      fast: pl.play3d.room.fast,
      world: pl.play3d.room.world,
    };
    const worldNotes = {
      idle: pl.play3d.room.worldNote,
      ready: pl.play3d.room.worldReady,
      offline: pl.play3d.room.worldOffline,
      "missing-engine": pl.play3d.room.worldMissingEngine,
      error: pl.play3d.room.worldError,
    };
    const roomButtons = new Map(
      roomModes.map((mode) => [
        mode,
        makeText("button", `room-${mode}`, roomLabels[mode]),
      ]),
    );
    const roomShots: { raster: Raster; camera: Camera }[] = [];
    const addShot = makeText(
      "button",
      "room-add-shot",
      pl.play3d.room.addShot(0),
    );
    const fuse = makeText(
      "button",
      "room-multiview",
      pl.play3d.room.buildMultiview,
    );
    const roomControl = createRoomControl({
      buildFast: async () => {
        const shot = roomShot;
        const border =
          localCloud && shot?.camera
            ? await outpaintBorder(shot.camera, shot.raster)
            : undefined;
        return buildFastRoom(roomBackground, border);
      },
      buildWorld: async () => {
        if (!synthetic && !roomShot?.camera) return { status: "error" };
        const { raster, camera } = currentShot(roomShot);
        const health = await checkRoomHealth(roomServer);
        if (!health.ok) return { status: "offline" };
        if (!health.engines.includes("sharp"))
          return { status: "missing-engine" };
        const result = await requestSharpRoom(roomServer, raster, {
          outpaint: health.outpaint && localCloud,
        });
        return worldOutcome(result, camera);
      },
      buildMultiview: async () => {
        const camera = roomShots[0]?.camera;
        if (!camera) return { status: "error" };
        const health = await checkRoomHealth(roomServer);
        if (!health.ok) return { status: "offline" };
        if (!health.engines.includes("da3"))
          return { status: "missing-engine" };
        const result = await requestMultiviewRoom(
          roomServer,
          roomShots.map((shot) => shot.raster),
        );
        return worldOutcome(result, camera);
      },
      captureShot: () => {
        if (!synthetic && !roomShot?.camera) return false;
        roomShots.push(currentShot(roomShot));
        return true;
      },
      clearShots: () => {
        roomShots.length = 0;
      },
      apply: scene.setRoomLayer,
      render: ({ mode, busy, status, shots }) => {
        const world = mode === "world";
        roomBuild.textContent = busy
          ? pl.play3d.room.busy
          : pl.play3d.room.build;
        roomBuild.toggleAttribute("disabled", busy);
        roomBuild.setAttribute("aria-busy", String(busy));
        for (const [name, button] of roomButtons)
          button.setAttribute("aria-pressed", String(name === mode));
        roomNote.textContent = world ? worldNotes[status] : "";
        addShot.hidden = fuse.hidden = !world;
        addShot.textContent = pl.play3d.room.addShot(shots);
        addShot.toggleAttribute("disabled", busy || shots >= MAX_SHOTS);
        fuse.toggleAttribute("disabled", busy || shots < MIN_SHOTS);
      },
    });
    addShot.addEventListener("click", () => {
      roomControl.addShot();
    });
    fuse.addEventListener("click", () => {
      void roomControl.runMultiview();
    });
    roomBuild.addEventListener("click", () => {
      void roomControl.run();
    });
    for (const [mode, button] of roomButtons)
      button.addEventListener("click", () => {
        void roomControl.select(mode);
      });
    rooms.setAttribute("role", "group");
    rooms.setAttribute("aria-label", pl.play3d.room.label);
    rooms.append(roomBuild, ...roomButtons.values(), addShot, fuse);
    void roomControl.select(fast ? "off" : roomMode(query));
    const updateDepth = depthPanel(container, overlays);
    const updateStatus = handStatus(toolbar);
    if (!browserOnly) {
      signalPanel(toolbar, overlays, parsedSignals.panel);
      overlays.append(refreshControl());
    }
    if (browserOnly) container.append(liveOptionsStrip());
    if (fast) {
      rooms.remove();
      overlays.remove();
      toolbar.append(makeText("span", "latency-fast", pl.latencyFast));
    }
    updateStatus(false);
    toolbar.append(roomNote, status, hint);
    showCloud(cloudVisible);
    showPressed(scene.viewpoint());
    container.append(toolbar);
    updateComparison();
    const locate = (event: PointerEvent): { x: number; y: number } =>
      toNdc(
        { x: event.clientX, y: event.clientY },
        canvas.getBoundingClientRect(),
      );
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      const at = locate(event);
      pointer.down(event.pointerId, at.x, at.y);
    });
    for (const type of ["pointerup", "pointercancel"]) {
      canvas.addEventListener(type, (event) => {
        pointer.up((event as PointerEvent).pointerId);
      });
    }
    return {
      mark: (pitch, mark, on) => {
        if (mark === "pressed" || lab === "live") view.mark(pitch, mark, on);
      },
      start: view.start,
      stop: () => {
        view.stop();
        timer?.clear();
        rgbMesh?.update({ visible: false, filter: false });
        observations.setPreview(false);
        calm.reset();
        tracked.reset();
        poses = [];
        scene.scene.environmentIntensity = 0.62;
        for (const rig of rigs) rig.root.visible = false;
        pointer.releaseAll();
      },
    };
  } catch (error) {
    console.error("3D play view off. WebGL is not available.", error);
    return null;
  }
}

function buildHandStage(
  container: HTMLElement,
  input: KeyboardInput,
  sceneAt: (nowMs: number) => GameScene | null,
  onVisible: (visible: boolean) => void,
): HandStage {
  let current: HandCue | null = null;
  const stage = createStage({
    load: (onLost) =>
      loadPlayView(container, input, sceneAt, () => current, onLost),
    render: (visible, state) => {
      container.hidden = !visible;
      if (state === null) delete container.dataset["state"];
      else container.dataset["state"] = state;
      document.body.classList.toggle("hand-on", visible);
      onVisible(visible);
    },
  });
  return {
    show: stage.show,
    mark: stage.mark,
    setCue: (next) => {
      current = next;
      container.dataset["finger"] = String(next?.finger ?? "");
      container.dataset["hand"] = next?.hand ?? "";
      container.dataset["position"] = String(next?.position ?? "");
      container.dataset["pitch"] = String(next?.pitch ?? "");
    },
  };
}

function makeDemoButton(onClick: () => void): HTMLElement {
  const button = makeText("button", "demo", pl.demo);
  button.addEventListener("click", onClick);
  return button;
}

function makeRecordTestButton(onClick: () => void): HTMLElement {
  const button = makeText("button", "record-test", pl.home.recordTest);
  button.addEventListener("click", onClick);
  return button;
}

function makeSwitch(
  id: string,
  item: KeyboardSwitch,
  onChange: (checked: boolean) => void,
): HTMLElement {
  const label = document.createElement("label");
  label.className = "switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.dataset["id"] = id;
  input.checked = item.checked;
  input.addEventListener("change", () => {
    onChange(input.checked);
  });
  label.append(input, ` ${item.label}`);
  return label;
}

interface HomeHandlers {
  onSong: (id: string) => void;
  onMode: (mode: Mode) => void;
  onSpeed: (percent: number) => void;
  onHints: (on: boolean) => void;
  onHandView: (on: boolean) => void;
  onFingering: (method: FingeringMethod) => void;
  onCameraCheck: (on: boolean) => void;
  onSound: (program: number) => void;
  onTree: (on: boolean) => void;
  onTreeAddress: (text: string) => void;
  onTreeCheck: (text: string) => void;
  onMidiControls: (on: boolean) => void;
  onAction: (action: AppAction) => void;
  onRecordTest: () => void;
}

function makeChoices(
  group: string,
  items: Choice[],
  onPick: (id: string) => void,
): HTMLElement {
  const box = document.createElement("div");
  box.className = "choices";
  box.dataset["id"] = group;
  for (const item of items) {
    const button = makeText("button", `${group}-${item.id}`, item.label);
    button.setAttribute("aria-pressed", String(item.selected));
    button.addEventListener("click", () => {
      onPick(item.id);
    });
    box.append(button);
  }
  return box;
}

function makeCarols(
  items: Choice[],
  onPick: (id: string) => void,
): HTMLElement {
  const box = document.createElement("div");
  box.className = "choices carols";
  box.dataset["id"] = "song";
  items.forEach((item, index) => {
    const card = makeText("button", `song-${item.id}`, item.label);
    card.className = `carol tone-${String(index % CAROL_TONES)}`;
    card.setAttribute("aria-pressed", String(item.selected));
    card.addEventListener("click", () => {
      onPick(item.id);
    });
    box.append(card);
  });
  return box;
}

function makeSlider(
  item: SpeedSlider,
  onChange: (percent: number) => void,
): HTMLElement {
  const label = document.createElement("label");
  label.className = "slider";
  const input = document.createElement("input");
  input.type = "range";
  input.dataset["id"] = "speed";
  input.setAttribute("aria-label", item.label);
  input.min = String(item.min);
  input.max = String(item.max);
  input.step = String(item.step);
  input.value = String(item.value);
  const text = document.createElement("span");
  text.textContent = item.text;
  input.addEventListener("input", () => {
    text.textContent = pl.home.tempoValue(Number(input.value));
  });
  input.addEventListener("change", () => {
    onChange(Number(input.value));
  });
  label.append(`${item.label} `, input, " ", text);
  return label;
}

function makeTreeSection(form: TreeForm, on: HomeHandlers): HTMLElement {
  const section = document.createElement("section");
  section.dataset["id"] = "tree";
  const input = document.createElement("input");
  input.type = "text";
  input.dataset["id"] = "tree-address";
  input.setAttribute("aria-label", form.addressLabel);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.value = form.address;
  input.addEventListener("change", () => {
    on.onTreeAddress(input.value);
  });
  const label = document.createElement("label");
  label.className = "field";
  label.append(`${form.addressLabel} `, input);
  const check = makeText("button", "tree-check", form.checkLabel);
  check.addEventListener("click", () => {
    on.onTreeCheck(input.value);
  });
  const parts: HTMLElement[] = [
    makeText("h3", "tree-heading", form.heading),
    makeSwitch("tree-switch", form.toggle, on.onTree),
    label,
    check,
  ];
  if (form.status !== null) {
    parts.push(makeText("p", "tree-status", form.status));
  }
  section.replaceChildren(...parts);
  return section;
}

function makeMidiSection(form: MidiForm, on: HomeHandlers): HTMLElement {
  const section = document.createElement("section");
  section.dataset["id"] = "midi-controls";
  const legend = document.createElement("ul");
  legend.dataset["id"] = "midi-controls-legend";
  legend.replaceChildren(
    ...form.legend.map((row) =>
      makeText("li", `midi-key-${row.key}`, `${row.key} — ${row.label}`),
    ),
  );
  section.replaceChildren(
    makeSwitch("midi-controls-switch", form.toggle, on.onMidiControls),
    legend,
  );
  return section;
}

function makeSettingsFields(form: HomeForm, on: HomeHandlers): HTMLElement[] {
  return [
    makeChoices("mode", form.modes, (id) => {
      on.onMode(id as Mode);
    }),
    makeSlider(form.speed, on.onSpeed),
    makeSwitch("hints", form.hints, on.onHints),
    makeSwitch("hand-view", form.handView, on.onHandView),
    ...(form.handView.checked && !(observe && trackHands())
      ? [
          makeSwitch(
            "teacher",
            { label: pl.play3d.teacher, checked: teacher },
            (on) => {
              teacher = on;
              localStorage.setItem(teacherKey, String(on));
            },
          ),
        ]
      : []),
    ...(form.cameraCheck && form.handView.checked
      ? [
          makeSwitch(
            "track",
            { label: pl.camera.track, checked: trackHands() },
            (on) => {
              localStorage.setItem(trackKey, String(on));
            },
          ),
        ]
      : []),
    ...(form.cameraCheck
      ? [makeSwitch("camera-check", form.cameraCheck, on.onCameraCheck)]
      : []),
    makeText("span", "fingering-label", form.fingeringLabel),
    makeChoices("fingering", form.fingerings, (id) => {
      on.onFingering(id as FingeringMethod);
    }),
    makeText("span", "sound-label", form.soundLabel),
    makeChoices("sound", form.sounds, (id) => {
      on.onSound(Number(id));
    }),
    makeMidiSection(form.midi, on),
    makeTreeSection(form.tree, on),
  ];
}

function makeSettings(parts: HTMLElement[]): HTMLElement {
  const details = document.createElement("details");
  details.className = "settings";
  details.dataset["id"] = "settings";
  details.open = settingsOpen;
  details.addEventListener("toggle", () => {
    settingsOpen = details.open;
  });
  const summary = document.createElement("summary");
  summary.textContent = pl.home.settings;
  const body = document.createElement("div");
  body.className = "settings-body";
  body.replaceChildren(...parts);
  details.replaceChildren(summary, body);
  return details;
}

function makeActionButton(
  item: { action: AppAction; label: string },
  onAction: (action: AppAction) => void,
): HTMLElement {
  const button = makeText("button", item.action, item.label);
  button.addEventListener("click", () => {
    onAction(item.action);
  });
  return button;
}

function makeHomeScreen(
  view: View,
  form: HomeForm,
  onAction: (action: AppAction) => void,
  onDemo: () => void,
  on: HomeHandlers,
): HTMLElement[] {
  const pick = (id: string) => {
    on.onSong(id);
    on.onAction("play");
  };
  const settings = [
    ...makeSettingsFields(form, on),
    ...view.buttons.map((item) => makeActionButton(item, onAction)),
    makeDemoButton(onDemo),
    ...(offline ? [] : [makeRecordTestButton(on.onRecordTest)]),
    ...(view.keyboardSwitch
      ? [
          makeSwitch("keyboard-switch", view.keyboardSwitch, () => {
            onAction("toggleKeyboard");
          }),
        ]
      : []),
  ];
  const texts: [string, string, string | null][] = [
    ["p", "chip", view.chip],
    ["p", "message", view.message],
    ["p", "tree-warning", view.warning],
  ];
  return [
    ...texts.flatMap(([tag, id, text]) =>
      text === null ? [] : [makeText(tag, id, text)],
    ),
    makeCarols(form.songs, pick),
    makeActionButton(form.play, onAction),
    makeSettings(settings),
  ];
}

function drawHome(
  root: HTMLElement,
  view: View,
  form: HomeForm,
  onAction: (action: AppAction) => void,
  onDemo: () => void,
  home: HomeHandlers,
): void {
  const previous = root.querySelector<HTMLDetailsElement>(
    'details[data-id="settings"]',
  );
  if (previous) settingsOpen = previous.open;
  const heading = document.createElement("h1");
  heading.textContent = pl.appTitle;
  const header = document.createElement("header");
  header.append(heading, makeSquares());
  const body = document.createElement("main");
  body.replaceChildren(...makeHomeScreen(view, form, onAction, onDemo, home));
  root.replaceChildren(header, body);
}

function drawView(
  root: HTMLElement,
  view: View,
  onAction: (action: AppAction) => void,
  onDemo: () => void,
  home: HomeHandlers,
): void {
  root.classList.toggle("home", view.screen === "home");
  if (view.home) {
    drawHome(root, view, view.home, onAction, onDemo, home);
    return;
  }
  const heading = document.createElement("h1");
  heading.textContent = pl.appTitle;
  const parts: HTMLElement[] = [heading];
  if (view.title) parts.push(makeText("h2", "title", view.title));
  if (view.chip) parts.push(makeText("p", "chip", view.chip));
  if (view.big) parts.push(makeText("div", "channel", view.big));
  if (view.message) parts.push(makeText("p", "message", view.message));
  if (view.warning) parts.push(makeText("p", "tree-warning", view.warning));
  if (view.question) parts.push(makeText("p", "question", view.question));
  for (const item of view.buttons) parts.push(makeActionButton(item, onAction));
  root.replaceChildren(...parts);
}

function makeKey(model: KeyModel, input: KeyboardInput): HTMLElement {
  const key = document.createElement("div");
  key.className = model.black ? "key black" : "key white";
  key.dataset["midi"] = String(model.pitch);
  key.setAttribute("aria-label", pl.pianoKey(model.label));
  key.style.left = `${String(model.left)}%`;
  key.style.width = `${String(model.width)}%`;
  if (model.strip !== null) {
    const strip = document.createElement("div");
    strip.className = "strip";
    strip.style.background = model.strip;
    key.append(strip);
  }
  if (model.shortcut !== undefined) {
    const hint = document.createElement("div");
    hint.className = "shortcut";
    hint.textContent = model.shortcut;
    key.append(hint);
  }
  key.addEventListener("pointerdown", () => {
    input.down(model.pitch);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    key.addEventListener(type, () => {
      input.up(model.pitch);
    });
  }
  return key;
}

function buildKeyboard(
  container: HTMLElement,
  input: KeyboardInput,
): KeyboardView {
  container.setAttribute("aria-label", pl.keyboardLabel);
  const keys = new Map<number, HTMLElement>();
  for (const model of keyModels()) {
    keys.set(model.pitch, makeKey(model, input));
  }
  container.replaceChildren(...keys.values());
  return {
    mark: (pitch, mark: Mark, on) => {
      const key = keys.get(pitch);
      if (key) key.toggleAttribute(`data-${mark}`, on);
    },
  };
}

const MAX_LOGGED_NOTES = 200;
function logNotes(bus: NoteBus): void {
  const notes: NoteEvent[] = [];
  Object.defineProperty(window, "__noteEvents", { value: notes });
  bus.subscribe((event) => {
    if (log.active())
      log.add({ kind: "sound", source: "bus", t: log.time(), event });
    notes.push(event);
    if (notes.length > MAX_LOGGED_NOTES) notes.shift();
  });
}

function wireComputerKeys(bus: NoteBus): void {
  const keys = createComputerKeys(bus.emit);
  window.addEventListener("keydown", (event) => {
    keys.down(event);
  });
  window.addEventListener("keyup", (event) => {
    keys.up(event);
  });
  window.addEventListener("blur", keys.releaseAll);
}

function browserSynth(): Synth {
  return createLazySynth(() => createWebAudioSynth(new AudioContext()));
}

function midiRequester(): (() => Promise<MidiAccessLike>) | null {
  const probe: { requestMIDIAccess?: unknown } = navigator;
  if (typeof probe.requestMIDIAccess !== "function") return null;
  return () => navigator.requestMIDIAccess({ sysex: false });
}

const CAMERA_WIDTH = 320;
const CAMERA_HEIGHT = 240;
const sizeKey = "klawe-melodie.tagSize";
const offsetKey = "klawe-melodie.tagOffset";
let tagSize = localStorage.getItem(sizeKey) === "20" ? 20 : 25;
function readOffset() {
  try {
    const value = JSON.parse(
      localStorage.getItem(offsetKey) ?? "null",
    ) as Offset | null;
    if (
      value &&
      [value.dx, value.dy, value.dz, value.yaw].every(Number.isFinite)
    )
      return value;
  } catch {
    localStorage.removeItem(offsetKey);
  }
}
let tagOffset = readOffset();
function syncRecordingFlag(): void {
  document.body.dataset["sessionRecording"] = String(log.active());
}
const log = recorder(
  {
    build: "astra-world-7",
    tagOffset,
    model: synthetic ? "fixture" : "hand_landmarker.task",
    mirrored: !synthetic,
    imageSize: [CAMERA_WIDTH, CAMERA_HEIGHT],
    offsetMs: 0,
  },
  () => performance.now(),
);

let observe: ((e: Entry) => void) | undefined;
const detectorSignals = () => ({
  signals: signals.state,
  prior: () => scorePrior,
});
let scorePrior: ScorePrior | undefined;
let detect = detector({
  ...alignment(log.session()),
  ...detectorSignals(),
  anatomy,
});
let detected: Output | undefined;
let playbackOutput: Output | undefined;
let controls = defaults;
let displayed: Output | undefined;
let displayOffset = 0;
const frames = presentation();
let drawWorld: ((o?: Output) => void) | undefined;
function present() {
  displayed = frames.read(
    fast && lab !== "review" ? { ...controls, latency: 0 } : controls,
  );
  if (lab === "review") playbackOutput = displayed;
  displayOffset = frames.latestTime() - (displayed?.t ?? 0);
  drawWorld?.(displayed);
}
function display(output: Output, kind: Entry["kind"]) {
  if (kind === "reset") frames.clear();
  frames.push(output, kind === "camera");
  present();
}
function resetDetection() {
  instant?.reset();
  observations.reset();
  detected = undefined;
  frames.clear();
  present();
  detect = detector({
    ...alignment(log.session()),
    anatomy,
    tagOffset,
    ...detectorSignals(),
  });
}
function publish(sample: Sample) {
  const entry = log.add(sample);
  if (isInput(entry)) {
    if (entry.kind === "reset" || entry.kind === "resetOffset")
      observations.reset();
    if (entry.kind === "reset") instant?.reset();
    const start = performance.now();
    detected = detect(entry);
    if (entry.kind === "camera" && !localCloud)
      instant?.measure(
        detected,
        entry.frame.atMs,
        performance.now() - start,
        detected.t,
      );
    if (entry.kind === "midi") entry.assignmentCompletedMs = log.time();
    if (detected.tagOffset !== tagOffset) {
      tagOffset = detected.tagOffset;
      if (tagOffset) localStorage.setItem(offsetKey, JSON.stringify(tagOffset));
      else localStorage.removeItem(offsetKey);
    }
    if (lab !== "review") display(detected, entry.kind);
    const output = log.add({ kind: "output", value: detected });
    observe?.(entry);
    observe?.(output);
  } else observe?.(entry);
}

function diagnostics(section: HTMLElement) {
  const ui = pl.tracking;
  const state = document.createElement("p");
  const correction = document.createElement("p");
  const refinements = new Map<number, string>();
  const chart = document.createElement("canvas");
  chart.width = 450;
  chart.height = 108;
  const ctx = chart.getContext("2d");
  const tips = document.createElement("pre");
  const list = document.createElement("div");
  const marks = document.createElement("div");
  section.append(
    state,
    correction,
    ui.chart,
    chart,
    ui.tips,
    tips,
    ui.notes,
    list,
    marks,
  );
  let output: Output | undefined;
  let frame: HandFrame | undefined;
  const rows = new Map<number, HTMLDetailsElement>();
  const id = (item: Id | null) =>
    item ? `${item.side}${String(item.finger)}` : ui.unknown;
  function refine(r: NonNullable<Output["refinement"]>) {
    const detail = [
      `${ui.refinement} #${String(r.count)}`,
      id(r),
      `X: ${r.before.toFixed(3)} → ${r.after.toFixed(3)} W`,
      `Z: ${r.depthBefore.toFixed(3)} → ${r.depthAfter.toFixed(3)} W`,
      `${ui.keyCentre}: ${r.targetX.toFixed(2)} W`,
      `${ui.handScale}: ${r.scale.toFixed(3)} W`,
    ].join(" · ");
    correction.textContent = detail;
    refinements.set(r.onSeq, detail);
  }
  function plot(pads: Extract<Entry, { kind: "render" }>["pads"]) {
    if (!ctx) return;
    ctx.fillStyle = "#f2f6ff";
    ctx.fillRect(0, 0, 450, 108);
    ctx.fillStyle = "#26354c";
    for (let i = 1; i < 15; i++) {
      ctx.fillRect(i * 30, 0, 1, 108);
      if (![0, 3].includes(i % 7)) ctx.fillRect(i * 30 - 9, 0, 18, 65);
    }
    const point = (
      p: { x: number; z: number },
      symbol: string,
      color: string,
    ) => {
      ctx.font = "bold 18px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = color;
      ctx.fillText(symbol, p.x * 30, 60 + p.z * 18);
    };
    for (const h of output?.hands ?? [])
      for (const tip of h.tips) point(tip.measured, "●", "#197bdd");
    for (const d of displayed?.held ?? [])
      if (d.contact) point(d.contact, "×", "#d93728");
    for (const pad of pads) point(pad, "○", "#009465");
  }
  const errors = new Map<number, string>();
  const labels = new Map<number, string>();
  const decisions = new Map<number, Decision>();
  function detail(raw: Decision) {
    decisions.set(raw.onSeq, raw);
    const d = confident(raw, controls.threshold);
    const row = rows.get(d.onSeq);
    const summary = row?.querySelector("summary");
    if (!row || !summary) return;
    summary.textContent = `${summary.dataset["note"] ?? ""} · ${id(d.chosen)}${labels.get(d.onSeq) ?? ""}`;
    const reason =
      (ui.reasons as Record<string, string>)[d.reason] ?? ui.unknown;
    const scores = d.ranked.map(
      (c) => `${id(c)}: ${c.distanceW.toFixed(2)} W · ${c.score.toFixed(2)}`,
    );
    const body = document.createElement("pre");
    body.textContent = [
      ui.scores,
      reason + " · " + (errors.get(d.onSeq) ?? "—"),
      ...(refinements.has(d.onSeq) ? [refinements.get(d.onSeq)] : []),
      ...scores,
    ].join("\n");
    row.replaceChildren(summary, body);
  }
  function show(e: Entry) {
    if (e.kind === "reset") {
      frame = output = undefined;
      correction.textContent = ui.noRefinements;
      tips.textContent = "";
      plot([]);
    }
    if (e.kind === "label") {
      labels.set(
        e.onSeq,
        ` · ${pl.live.label}: ${e.actual ? id(e.actual) : pl.live.unknown}`,
      );
      const d = decisions.get(e.onSeq);
      if (d) detail(d);
    }
    if (e.kind === "mark") {
      const item = document.createElement("p");
      item.textContent = `#${String(e.onSeq ?? e.seq)} · ${e.t.toFixed()} ms · ${e.text}`;
      marks.prepend(item);
      const row = rows.get(e.onSeq ?? e.seq);
      if (row) row.dataset["marked"] = "true";
    }
    if (e.kind === "camera") frame = e.frame;
    if (e.kind === "output") {
      output = e.value;
      if (output.refinement) refine(output.refinement);
      for (const d of output.changes) detail(d);
      tips.textContent = output.hands
        .flatMap((h) =>
          h.tips.map(
            (t) =>
              `${id(t)} · ${[t.measured.x, t.measured.y, t.measured.z].map((v) => v.toFixed(2)).join("/")} · ${String(t.under ?? "—")}`,
          ),
        )
        .join("\n");
    }
    const age = frame ? e.receivedMs - frame.atMs - offset : null;
    const status =
      !frame?.hands.length || (age ?? 0) >= proposed.hideMs
        ? ui.lost
        : (age ?? 0) > proposed.gapMs
          ? ui.stale
          : ui.tracked;
    state.textContent = `${ui.tracking}: ${status} · ${ui.age}: ${age?.toFixed() ?? "—"} ms · ${ui.calibration}: ${output?.calibration ? ui.yes : ui.no} · ${ui.drift}: ${output?.drift ? ui.yes : ui.no}`;
    if (e.kind === "render" || e.kind === "output")
      plot(e.kind === "render" ? e.pads : []);
    if (e.kind === "render")
      for (const d of output?.held ?? []) {
        const p = e.pads.find((p) => id(p) === id(d.chosen));
        const c = d.contact;
        if (p && c) {
          const error =
            Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z).toFixed(3) + " W";
          errors.set(
            d.onSeq,
            p.unreachable ? `${pl.live.unreachable} · ${error}` : error,
          );
          detail(d);
        }
      }
    const note = noteRow(e);
    if (!note) return;
    const row = document.createElement("details");
    row.dataset["seq"] = String(note.seq);
    const summary = document.createElement("summary");
    summary.dataset["note"] =
      summary.textContent = `#${String(note.seq)} · ${String(note.note)} · ${note.t.toFixed(1)} ms · ${ui[note.type]}`;
    row.append(summary, ui.unknown);
    list.append(row);
    rows.set(note.seq, row);
    list.scrollTop = list.scrollHeight;
  }
  let offset = 0;
  function clear(offsetMs = 0) {
    offset = offsetMs;
    frame = output = undefined;
    tips.textContent = state.textContent = "";
    correction.textContent = ui.noRefinements;
    refinements.clear();
    rows.clear();
    labels.clear();
    errors.clear();
    decisions.clear();
    list.replaceChildren();
    marks.replaceChildren();
    plot([]);
  }
  clear();
  function focus(seq: number) {
    const row = rows.get(seq);
    if (!row) return;
    row.open = true;
    row.dataset["marked"] = "true";
    row.scrollIntoView({ block: "nearest" });
  }
  return {
    show,
    clear,
    focus,
    refresh: () => {
      decisions.forEach(detail);
      plot([]);
    },
  };
}

function keyName(pitch: number) {
  return pitch === 60
    ? pl.live.middleC
    : `${pl.live.notes[pitch % 12] ?? ""}${String(Math.floor(pitch / 12) - 1)}`;
}
function instruction(task: Task) {
  const ui = pl.live,
    side = ui.side[task.side];
  switch (task.kind) {
    case "tap":
      return ui.tap(
        ui.fingers[task.finger - 1] ?? "",
        ui.hands[task.side],
        keyName(task.pitch),
      );
    case "pair":
      return ui.pair(
        ui.hands[task.side],
        keyName(task.pitch),
        keyName(task.pitch + 12),
      );
    case "hold":
      return ui.hold(side, keyName(60), ui.fingers[task.side === "R" ? 0 : 4]);
    case "shift":
      return ui.shift(side, task.pitches.map(keyName).join(", "));
    case "exit":
      return ui.exit(side);
    case "return":
      return ui.return(side);
  }
}

function guided(box: HTMLElement, index: number, resetHands: () => void) {
  const ui = pl.live;
  const tasks = protocols[index] ?? [];
  const run = guide(tasks, publish, log.time);
  let configuring = true,
    anchor: number | null = synthetic ? null : 60;
  let warning = "";
  let canCalibrate = false;
  const mark = (text: string) => {
    publish({ kind: "mark", text, t: log.time() });
  };
  const status = document.createElement("strong");
  const prompt = document.createElement("p");
  const hint = document.createElement("small");
  box.setAttribute("aria-live", "polite");
  const actions = document.createElement("span");
  box.replaceChildren(status, prompt, hint, actions);
  let releaseTimer = 0;
  let holding = false;
  const calibrationKeys = new Set<number>();
  function targets(pitches: number[]) {
    highlight(pitches);
    hint.textContent = pitches.length ? ui.highlight : "";
  }
  const choice = (label: string, click: () => void) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = () => {
      click();
      draw();
    };
    actions.append(b);
  };
  function ask(seq: number, pitch: number) {
    prompt.textContent = `#${String(seq)} · ${keyName(pitch)} · ${ui.question}`;
    for (const side of ["R", "L"] as const) {
      for (const finger of [1, 2, 3, 4, 5] as const)
        choice(`${ui.side[side]} ${String(finger)}`, () => {
          run.answer({ side, finger });
        });
      actions.append(document.createElement("br"));
    }
    choice(ui.unknown, () => {
      run.answer(null);
    });
  }
  function draw() {
    targets([]);
    actions.replaceChildren();
    if (configuring) {
      status.textContent = ui.sessions[index] ?? "";
      prompt.textContent = synthetic ? ui.fixture : ui.setup;
      return;
    }
    if (calibrationKeys.size) {
      prompt.textContent = ui.release;
      return;
    }
    if (canCalibrate)
      choice(ui.recalibrate, () => {
        run.retry();
        resetHands();
        anchor = 60;
        warning = "";
      });
    if (anchor !== null) {
      status.textContent = `${ui.calibration} · ${ui.step([60, 84, 72].indexOf(anchor) + 1, 3)}`;
      targets([anchor]);
      prompt.textContent = warning + " " + ui.calibrate(keyName(anchor));
      return;
    }
    const task = run.task();
    if (!task) {
      status.textContent = ui.sessions[index] ?? "";
      prompt.textContent = ui.done;
      return;
    }
    status.textContent = ui.step(run.index() + 1, tasks.length);
    prompt.textContent = instruction(task);
    if (task.kind === "exit" || task.kind === "return") {
      const text = task.kind === "exit" ? ui.markExit : ui.markReturn;
      choice(text, () => {
        mark(`${text} · ${ui.side[task.side]}`);
        run.next();
      });
      return;
    }
    const q = run.question();
    const remaining = run.remaining(task);
    if (q) {
      ask(q.seq, q.note);
      if (!targetKeys(task).includes(q.note)) {
        targets(remaining);
        hint.textContent = ui.wrongKey(keyName(q.note));
      }
    } else if (run.ready()) {
      prompt.textContent = ui.saved;
      choice(run.index() + 1 === tasks.length ? ui.finish : ui.next, run.next);
    } else if (run.pressed()) {
      if ((task.kind === "hold" || task.kind === "pair") && remaining.length) {
        targets(remaining);
        prompt.textContent = ui.missingKeys(remaining.map(keyName).join(", "));
      } else if (task.kind === "hold" && holding)
        prompt.textContent = ui.keepHolding;
      else if (task.kind === "pair" && run.pressed() === 2)
        prompt.textContent = ui.releaseFirst(ui.hands[task.side]);
      else prompt.textContent = ui.release;
    } else if (task.kind === "shift" && remaining.length) {
      targets(remaining.slice(0, 1));
      const pitch = Number(remaining[0]);
      const position = task.pitches.indexOf(pitch);
      const finger =
        task.pitches.length === 1
          ? 1
          : task.side === "R"
            ? position
            : 4 - position;
      prompt.textContent = ui.tap(
        ui.fingers[finger] ?? "",
        ui.hands[task.side],
        keyName(pitch),
      );
      if (!run.answered() && task.pitches.length > 1)
        hint.textContent = instruction(task);
    } else targets(remaining);
    if (run.answered()) choice(ui.correct, run.correct);
    choice(ui.repeat, () => {
      run.mark(ui.repeat);
      run.retry();
    });
  }
  function receive(e: Entry) {
    const row = noteRow(e);
    if (configuring || !row) return;
    if (anchor !== null || calibrationKeys.size) {
      if (row.type === "noteOff") {
        calibrationKeys.delete(row.note);
        draw();
        return;
      }
      calibrationKeys.add(row.note);
      const next = detected?.nextAnchor;
      warning =
        row.note !== anchor
          ? ui.wrongKey(keyName(row.note))
          : next === anchor
            ? ui.noFrame
            : "";
      if (detected?.drift) warning = ui.retryCalibration;
      if (next !== undefined) anchor = next;
    } else {
      run.receive(row);
      if (run.task()?.kind === "hold") {
        clearTimeout(releaseTimer);
        holding = run.pressed() === 5;
        if (holding)
          releaseTimer = window.setTimeout(() => {
            holding = false;
            if (box.contains(prompt)) draw();
          }, 2000);
      }
    }
    draw();
  }
  cameraReady = (available) => {
    canCalibrate = available && !synthetic;
    if (!available) anchor = null;
    configuring = false;
    draw();
  };
  mark(ui.sessions[index] ?? ui.title);
  draw();
  return { receive, mark: run.mark };
}

function captureVideo(
  stream: MediaStream,
  session: Session,
  finish: (blob?: Blob) => void,
) {
  if (
    typeof MediaRecorder === "undefined" ||
    !stream
      .getVideoTracks()
      .some((track) => track.enabled && track.readyState === "live")
  )
    return;
  try {
    const mimeType = videoType((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) return;
    const encoder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    encoder.onstart = () => {
      session.videoStartedEventMs = performance.now();
    };
    encoder.ondataavailable = (e) => {
      if (!e.data.size) return;
      session.videoFirstDataMs ??= performance.now();
      if (Number.isFinite(e.timecode))
        session.videoFirstTimecode ??= e.timecode;
      chunks.push(e.data);
    };
    encoder.onstop = () => {
      session.videoStopMs ??= performance.now();
      finish(chunks.length ? new Blob(chunks, { type: mimeType }) : undefined);
    };
    const start = performance.now();
    encoder.start(250);
    session.videoStartMs = start;
    session.videoMimeType = mimeType;
    return () => {
      if (encoder.state !== "inactive") {
        session.videoStopMs = performance.now();
        encoder.stop();
      }
    };
  } catch {
    return;
  }
}

function replayVideo(section: HTMLElement) {
  const video = document.createElement("video");
  video.hidden = true;
  video.muted = video.playsInline = true;
  video.style.width = "100%";
  video.setAttribute("aria-label", pl.tracking.video);
  section.append(video);
  let position = 0;
  function clear() {
    video.pause();
    if (video.src) URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.hidden = true;
    position = 0;
  }
  function load(file: Blob) {
    const t = position;
    clear();
    position = t;
    video.src = URL.createObjectURL(file);
    video.hidden = false;
    video.onloadedmetadata = () => {
      video.currentTime = Math.max(0, position);
    };
  }
  function sync(session: Session, elapsed: number, play = false) {
    position = videoSeconds(session, elapsed);
    if (video.hidden || !video.readyState) return;
    const t = Math.max(0, position);
    if (!play || position < 0 || t >= video.duration) video.pause();
    if (!play || Math.abs(video.currentTime - t) > 0.08) video.currentTime = t;
    if (play && position >= 0 && t < video.duration && video.paused)
      void video.play().catch(() => undefined);
  }
  return { video, clear, load, sync };
}

function opacitySlider(box: HTMLElement) {
  const input = document.createElement("input");
  input.type = "range";
  input.min = "25";
  input.max = "100";
  input.value = String(opacity);
  input.setAttribute("aria-label", pl.tracking.opacity);
  const label = document.createElement("span");
  label.textContent = `${input.value}%`;
  input.oninput = () => {
    opacity = input.valueAsNumber;
    label.textContent = `${input.value}%`;
    localStorage.setItem(opacityKey, input.value);
  };
  box.append(
    document.createElement("br"),
    pl.tracking.opacity,
    " ",
    label,
    input,
  );
}

function tuning(section: HTMLElement, change: (value: Controls) => void) {
  const ui = pl.tracking;
  const box = document.createElement("fieldset");
  const threshold = document.createElement("input");
  threshold.type = "range";
  threshold.min = "0";
  threshold.max = "1";
  threshold.step = "0.01";
  threshold.setAttribute("aria-label", ui.threshold);
  const score = document.createElement("span");
  const latency = document.createElement("select");
  latency.setAttribute("aria-label", ui.latency);
  ui.delays.forEach((name, i) => {
    latency.add(new Option(name, String(i)));
  });
  box.append(
    ui.threshold,
    " ",
    score,
    threshold,
    document.createElement("br"),
    ui.latency,
    ": ",
    latency,
  );
  opacitySlider(box);
  section.append(box);
  const update = () => {
    change({
      threshold: threshold.valueAsNumber,
      latency: latency.selectedIndex as Controls["latency"],
    });
  };
  threshold.oninput = latency.onchange = update;
  return (value: Controls) => {
    threshold.value = String(value.threshold);
    score.textContent = value.threshold.toFixed(2);
    latency.selectedIndex = value.latency;
  };
}

function tagControls(section: HTMLElement) {
  const ui = pl.tracking;
  const status = document.createElement("div");
  status.textContent = ui.noTags;
  const size = document.createElement("select");
  size.setAttribute("aria-label", ui.tagSize);
  for (const [index, label] of ui.tagSizes.entries())
    size.append(new Option(label, index === 0 ? "25" : "20"));
  size.value = String(tagSize);
  size.onchange = () => {
    tagSize = Number(size.value);
    localStorage.setItem(sizeKey, size.value);
    drawWorld?.(displayed);
  };
  const reset = document.createElement("button");
  reset.textContent = ui.resetOffset;
  reset.onclick = () => {
    publish({ kind: "resetOffset", t: log.time() });
  };
  section.append(status, ui.tagSize, size, reset);
  return (output?: Output) => {
    const ids = output?.tags?.map((tag) => tag.id).sort();
    const text = ids?.length ? ui.tags(ids) : ui.noTags;
    if (status.textContent !== text) status.textContent = text;
  };
}

function worldPanel(section: HTMLElement) {
  const ui = pl.tracking;
  const showTags = tagControls(section);
  const button = document.createElement("button");
  button.className = "during-capture";
  button.textContent = ui.world;
  button.setAttribute("aria-pressed", "false");
  const figure = document.createElement("figure");
  figure.className = "world";
  figure.hidden = true;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", ui.world);
  const caption = document.createElement("figcaption");
  figure.append(canvas, caption);
  section.append(button, figure);
  let view: ReturnType<typeof createWorldView> | undefined;
  let latest: Output | undefined;
  function draw(output?: Output) {
    latest = output;
    showTags(output);
    if (!view) return;
    const world = snapshot(output);
    const cells = view.draw({
      ...world,
      tagSize: lab === "review" ? output?.tagSize : tagSize,
      offset: output ? output.tagOffset : tagOffset,
    });
    canvas.dataset["tagCells"] = String(cells);
    const error = output?.reprojection;
    caption.textContent = [
      output?.registered ? ui.locked : ui.fallback,
      `${ui.visible}: ${world.visibleKeyRange?.join("–") ?? "—"} (${String(world.visibleKeys.length)}/61)`,
      `${ui.projection}: ${error ? `${error.mm.toFixed(1)} mm · ${error.px.toFixed(1)} px` : "—"}`,
      ui.legend,
      ui.orbit,
    ].join("\n");
  }
  button.onclick = () => {
    figure.hidden = !figure.hidden;
    button.setAttribute("aria-pressed", String(!figure.hidden));
    if (figure.hidden) {
      view?.dispose();
      view = undefined;
      return;
    }
    void import("./world/view")
      .then(({ createWorldView }) => {
        if (figure.hidden || view) return;
        view = createWorldView(canvas);
        draw(latest);
      })
      .catch(() => {
        caption.textContent = ui.noWorld;
      });
  };
  return draw;
}

function sessionControls(
  container: HTMLElement,
  setLab: (mode: Lab) => boolean,
  reviewKeys: (pitches: number[]) => void,
  resetHands: () => void,
): () => void {
  const section = document.createElement("section");
  const title = document.createElement("h3");
  title.textContent = pl.tracking.title;
  section.append(title);
  const live = document.createElement("fieldset");
  const select = document.createElement("select");
  for (const text of pl.live.sessions) {
    const option = document.createElement("option");
    option.textContent = text;
    select.append(option);
  }
  const guideBox = document.createElement("article");
  const offset = document.createElement("input");
  offset.type = "number";
  offset.value = "0";
  offset.step = "1";
  offset.setAttribute("aria-label", pl.live.offset);
  const launch = document.createElement("button");
  launch.textContent = pl.live.title;
  live.append(
    select,
    launch,
    document.createElement("br"),
    pl.live.offset,
    offset,
    guideBox,
  );
  live.hidden = offline;
  section.append(live);
  drawWorld = worldPanel(section);
  let override = false;
  function configure(value: Controls) {
    controls = value;
    showControls(value);
    present();
    panel.refresh();
  }
  const showControls = tuning(section, (value) => {
    override = true;
    configure(value);
    if (log.active()) log.add({ kind: "controls", value });
  });
  showControls(controls);
  if (!offline && !synthetic) {
    const info = document.createElement("p");
    info.textContent = pl.tracking.captureInfo;
    section.append(info);
  }
  let capture: ReturnType<typeof guided> | undefined;
  let lastOn: number | undefined;
  const notice = document.createElement("output");
  const videoStatus = document.createElement("output");
  section.append(videoStatus);
  const syncStatus = document.createElement("output");
  syncStatus.dataset["id"] = "sync-status";
  section.append(syncStatus);
  const secondCamera = secondaryPanel(
    section,
    () => cameraStream?.getVideoTracks()[0]?.getSettings().deviceId,
  );
  let syncTimer: ReturnType<typeof setInterval> | undefined;
  const updateSync = () => {
    syncStatus.textContent = syncText(summarizeSync(log.session()));
  };
  let base = sessionName(new Date());
  let recording: Blob | undefined;
  let recording2: Blob | undefined;
  let stopVideo: (() => void) | undefined;
  let secondary: SecondaryCapture | undefined;
  async function beginSecondary() {
    const choice = secondCamera.choice();
    const session = log.session();
    if (!choice.id) return;
    const stream = await openSecondary(choice.id).catch(() => undefined);
    if (!stream) return;
    if (session !== log.session() || !log.active()) {
      releaseStream(stream);
      return;
    }
    session.secondaryCameraLabel = choice.label;
    secondary = captureSecondary(stream, session, {
      add: (sample) => void log.add(sample),
      time: log.time,
      finish: (blob) => {
        if (session !== log.session() || loaded) return;
        secondary = undefined;
        recording2 = blob;
        saveVideo2.hidden = !blob || log.active();
      },
    });
    if (!secondary) releaseStream(stream);
  }
  function connect(stream: MediaStream) {
    if (stopVideo || recording || !log.active()) return;
    const session = log.session();
    void secondCamera.refresh();
    stopVideo = captureVideo(stream, session, (blob) => {
      if (session !== log.session() || loaded) return;
      stopVideo = undefined;
      recording = blob;
      videoStatus.textContent = blob
        ? pl.tracking.videoReady
        : pl.tracking.noVideo;
      saveVideo.hidden = !recording || log.active();
      save.disabled = log.active();
    });
    if (stopVideo) videoStatus.textContent = pl.tracking.recordingVideo;
  }
  const button = (label: string, click: () => void) => {
    const el = document.createElement("button");
    el.textContent = label;
    if (
      label === pl.tracking.stop ||
      label === pl.tracking.mark ||
      label === pl.tracking.details
    )
      el.className = "during-capture";
    el.onclick = click;
    section.append(el);
    return el;
  };
  const start = button(pl.tracking.start, () => {
    if (lab === "review") setLab(null);
    reset();
    loaded = undefined;
    log.start();
    syncRecordingFlag();
    log.session().tagOffset = tagOffset;
    log.session().controls = controls;
    override = false;
    base = sessionName(new Date());
    recording = stopVideo = recording2 = undefined;
    secondary?.stop();
    secondary = undefined;
    void secondCamera.refresh();
    movie.clear();
    save.disabled = saveVideo.hidden = saveVideo2.hidden = true;
    videoStatus.textContent = pl.tracking.noVideo;
    attachVideo = connect;
    if (cameraStream) connect(cameraStream);
    else if (!lab && !offline) setLab("free");
    void beginSecondary();
    updateSync();
    clearInterval(syncTimer);
    syncTimer = setInterval(updateSync, SYNC_REFRESH_MS);
    log.session().offsetMs = Number(offset.value) || 0;
    panel.clear(log.session().offsetMs);
    markIndex = 0;
    close.hidden = true;
    resetDetection();
    resetHands();
    lastOn = undefined;
    offset.disabled = true;
    launch.disabled = true;
    title.textContent = pl.live.active;
    if (lab !== "live") notice.textContent = pl.tracking.free;
    section.classList.add("capturing");
    container.scrollTop = 0;
    start.disabled = true;
    stop.disabled = false;
  });
  launch.onclick = () => {
    if (!setLab("live")) {
      notice.textContent = pl.live.leave;
      return;
    }
    start.click();
    select.disabled = true;
    capture = guided(guideBox, select.selectedIndex, resetHands);
  };
  const stop = button(pl.tracking.stop, () => {
    cancelAnimationFrame(animation);
    movie.video.pause();
    attachVideo = undefined;
    log.stop();
    clearInterval(syncTimer);
    if (!loaded) {
      log.session().syncSummary = summarizeSync(log.session());
      updateSync();
    }
    syncRecordingFlag();
    section.classList.remove("capturing");
    if (notice.textContent === pl.tracking.free) notice.textContent = "";
    stopVideo?.();
    secondary?.stop();
    saveVideo2.hidden = !recording2;
    save.disabled = !!stopVideo;
    saveVideo.hidden = !recording;
    if (lab === "live" || lab === "free") setLab(null);
    cameraReady = capture = undefined;
    guideBox.replaceChildren();
    offset.disabled = launch.disabled = select.disabled = false;
    title.textContent = pl.tracking.title;
    start.disabled = false;
    stop.disabled = true;
  });
  stop.disabled = true;
  const save = button(pl.tracking.save, () => {
    downloadText(`${base}.json`, JSON.stringify(loaded ?? log.session()));
  });
  save.disabled = true;
  const saveVideo = button(pl.tracking.saveVideo, () => {
    if (recording) downloadBlob(videoName(base, recording.type), recording);
  });
  saveVideo.hidden = true;
  const saveVideo2 = button(pl.tracking.saveVideo2, () => {
    if (recording2)
      downloadBlob(secondaryVideoName(base, recording2.type), recording2);
  });
  saveVideo2.hidden = true;
  let loaded: Session | undefined;
  let clock: ReturnType<typeof replay> | undefined;
  let animation = 0;
  function reset() {
    notice.textContent = "";
    playbackOutput = undefined;
    frames.clear();
    displayed = undefined;
    drawWorld?.();
    cancelAnimationFrame(animation);
    clock = undefined;
    panel.clear();
  }
  function playback(saved = false) {
    stop.click();
    reset();
    const session = loaded ?? log.session();
    if (recording && movie.video.hidden) movie.load(recording);
    movie.sync(session, 0);
    panel.clear(session.offsetMs);
    const hasNotes = session.entries.some((e) => noteRow(e) !== null);
    if (
      hasNotes ||
      session.entries.some(
        (e) =>
          e.kind === "camera" || e.kind === "render" || e.kind === "output",
      )
    )
      setLab("review");
    close.hidden = lab !== "review";
    const run = detector({ ...alignment(session), ...detectorSignals() });
    const down = new Set<number>();
    if (!override) configure(session.controls ?? defaults);
    let source: Entry["kind"] = "camera";
    clock = replay(
      session,
      (e) => {
        const note = noteRow(e);
        if (e.kind === "reset") down.clear();
        if (note?.type === "noteOn") down.add(note.note);
        if (note?.type === "noteOff") down.delete(note.note);
        if (note || e.kind === "reset") reviewKeys([...down]);
        panel.show(e);
        source = e.kind;
        if (saved) return;
        const output = run(e);
        display(output, e.kind);
        panel.show({
          kind: "output",
          value: output,
          seq: e.seq,
          receivedMs: e.receivedMs,
        });
      },
      (e) => {
        if (!override && e.kind === "controls") configure(e.value);
        if (saved && e.kind === "output") {
          display(e.value, source);
          if (!hasNotes) reviewKeys(e.value.held.map((d) => d.pitch));
          source = "camera";
          panel.show(e);
        }
        if (e.kind === "label" || e.kind === "mark" || e.kind === "render")
          panel.show(e);
        if (e.kind === "render" && playbackOutput) {
          playbackOutput =
            atRender(playbackOutput, e.t - displayOffset) ?? playbackOutput;
        }
      },
    );
    return clock;
  }
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json";
  file.hidden = true;
  file.onchange = () => {
    const selected = file.files?.[0];
    if (!selected) return;
    void selected
      .text()
      .then((text) => {
        loaded = readSession(text);
        override = false;
        stop.click();
        base = selected.name.replace(/\.json$/i, "");
        recording = stopVideo = recording2 = undefined;
        saveVideo.hidden = saveVideo2.hidden = true;
        save.disabled = false;
        videoStatus.textContent = "";
        syncStatus.textContent = loaded.syncSummary
          ? syncText(loaded.syncSummary)
          : "";
        movie.clear();
        markIndex = 0;
        const player = playback();
        player.frame();
        movie.sync(loaded, player.time());
        title.textContent = pl.tracking.title;
      })
      .catch(() => {
        title.textContent = pl.tracking.error;
      });
  };
  section.append(file);
  button(pl.tracking.load, () => {
    file.value = "";
    file.click();
  });
  const videoFile = document.createElement("input");
  videoFile.type = "file";
  videoFile.accept = "video/webm,video/mp4";
  videoFile.onchange = () => {
    const selected = videoFile.files?.[0];
    if (selected) movie.load(selected);
  };
  button(pl.tracking.loadVideo, () => {
    videoFile.value = "";
    videoFile.click();
  });
  function play(saved: boolean) {
    const player = playback(saved);
    stop.disabled = false;
    const origin = performance.now();
    function tick() {
      const session = loaded ?? log.session();
      const elapsed = performance.now() - origin;
      player.advance(elapsed);
      const running =
        !!player.peek() ||
        elapsed < (session.sessionEndMs ?? 0) - (session.sessionStartMs ?? 0);
      movie.sync(session, elapsed, running);
      if (running) animation = requestAnimationFrame(tick);
      else stop.disabled = true;
    }
    tick();
  }
  button(pl.tracking.replay, () => {
    play(false);
  });
  button(pl.tracking.skins, () => {
    play(true);
  });
  button(pl.tracking.step, () => {
    cancelAnimationFrame(animation);
    const player = clock ?? playback();
    player.frame();
    movie.sync(loaded ?? log.session(), player.time());
  });
  button(pl.tracking.mark, () => {
    if (!log.active()) return;
    if (capture) capture.mark(pl.tracking.mark);
    else
      publish({
        kind: "mark",
        text: pl.tracking.mark,
        t: log.time(),
        ...(lastOn ? { onSeq: lastOn } : {}),
      });
    const entry = log.session().entries.at(-1);
    if (entry?.kind === "mark")
      notice.textContent = `${pl.live.marked} #${String(entry.onSeq ?? entry.seq)}`;
  });
  let markIndex = 0;
  button(pl.live.jump, () => {
    const session = loaded ?? log.session();
    const marks = session.entries.filter(
      (e) => e.kind === "mark" && e.text === pl.tracking.mark,
    );
    const mark = marks[markIndex++ % marks.length];
    if (mark?.kind !== "mark") {
      notice.textContent = pl.live.none;
      return;
    }
    const player = playback();
    const id = mark.onSeq ?? mark.seq;
    while ((player.peek()?.seq ?? Infinity) <= id) player.step();
    movie.sync(session, player.time());
    if (mark.onSeq) {
      const label = session.entries.findLast(
        (e) => e.kind === "label" && e.onSeq === id,
      );
      if (label) panel.show(label);
      if (extra.hidden) details.click();
      panel.focus(mark.onSeq);
    }
    notice.textContent = `${pl.live.marked} #${String(id)}`;
  });
  const close = button(pl.live.back, () => {
    stop.click();
    reset();
    movie.clear();
    setLab(null);
    close.hidden = true;
  });
  close.hidden = true;
  section.append(notice);
  const movie = replayVideo(section);
  movie.video.onerror = () => {
    notice.textContent = pl.tracking.videoError;
  };
  const extra = document.createElement("aside");
  extra.hidden = true;
  const details = button(pl.tracking.details, () => {
    extra.hidden = !extra.hidden;
    details.textContent = extra.hidden
      ? pl.tracking.details
      : pl.tracking.hideDetails;
    details.setAttribute("aria-expanded", String(!extra.hidden));
  });
  section.append(extra);
  const panel = diagnostics(extra);
  const refresh = new Map<Entry["kind"], number>();
  observe = (e) => {
    if (log.active() && e.kind === "midi") {
      if (noteRow(e)?.type === "noteOn") lastOn = e.seq;
      capture?.receive(e);
    }
    if (
      fast &&
      (e.kind === "camera" ||
        e.kind === "render" ||
        (e.kind === "output" && !e.value.changes.length))
    ) {
      if (extra.hidden || performance.now() < (refresh.get(e.kind) ?? 0))
        return;
      refresh.set(e.kind, performance.now() + SYNC_REFRESH_MS);
    }
    if (!clock && (log.active() || !log.session().entries.length))
      panel.show(e);
  };
  container.prepend(section);
  return () => {
    if (log.active()) stop.click();
    else start.click();
  };
}
const SYNC_REFRESH_MS = 250;
const DOT_RADIUS = 4;
const FINGER_COLOURS = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5"];

async function hasCamera(): Promise<boolean> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.some((device) => device.kind === "videoinput");
  } catch {
    return false;
  }
}

const PREFERRED_VIDEO: MediaStreamConstraints = {
  video: {
    width: 1280,
    height: 720,
    frameRate: { ideal: 60 },
    facingMode: "user",
    advanced: [
      { width: 1280, height: 720, frameRate: 60 },
      { width: 960, height: 540, frameRate: 60 },
      { width: 640, height: 480, frameRate: 60 },
      { width: 1280, height: 720, frameRate: 30 },
    ],
  },
  audio: false,
};
const ANY_VIDEO: MediaStreamConstraints = { video: true, audio: false };
const RETRY_ERRORS = new Set(["OverconstrainedError", "NotFoundError"]);
const DENIED_ERRORS = new Set(["NotAllowedError", "PermissionDeniedError"]);
let announceCamera: (() => void) | undefined;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

async function requestStream(media: MediaDevices): Promise<MediaStream> {
  try {
    return await media.getUserMedia(PREFERRED_VIDEO);
  } catch (error) {
    if (!RETRY_ERRORS.has(errorName(error))) throw error;
    return media.getUserMedia(ANY_VIDEO);
  }
}

async function openStream(): Promise<MediaStream> {
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (!media?.getUserMedia) throw new CameraFailure("noCamera");
  try {
    const stream = await requestStream(media);
    cameraFound = true;
    announceCamera?.();
    return stream;
  } catch (error) {
    throw new CameraFailure(
      DENIED_ERRORS.has(errorName(error)) ? "denied" : "noCamera",
    );
  }
}

let captureId = 0;

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

async function openSource(
  video: HTMLVideoElement,
  signal: AbortSignal,
): Promise<Source> {
  if (synthetic) {
    const start = performance.now();
    const still = new URLSearchParams(location.search).has("still");
    const sample = (now: number) =>
      fixtureFrame(now, still ? 3000 : now - start);
    let animation = 0;
    function subscribe(emit: (frame: HandFrame) => void) {
      function draw(now: number) {
        latest = sample(now);
        publish({
          kind: "camera",
          captureId: ++captureId,
          frame: { ...latest, atMs: log.time(now) },
          estimatedTime: false,
        });
        emit(latest);
        animation = requestAnimationFrame(draw);
      }
      animation = requestAnimationFrame(draw);
    }
    return {
      sampleOnDemand: !fast,
      subscribe: fast ? subscribe : undefined,
      detect: sample,
      close: () => {
        cancelAnimationFrame(animation);
      },
    };
  }
  const stream = await openStream();
  const release = () => {
    if (cameraStream === stream) cameraStream = undefined;
    stopStream(stream);
    if (video.srcObject === stream) video.srcObject = null;
  };
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", release, { once: true });
    video.srcObject = stream;
    cameraStream = stream;
    attachVideo?.(stream);
    await video.play();
    signal.throwIfAborted();
    const capture = videoRaster();
    let rasterAtMs = -Infinity;
    function rasterDue(now: number) {
      if (!browserOnly) return true;
      if (!instantDepth() || now - rasterAtMs < 80) return false;
      rasterAtMs = now;
      return true;
    }
    const rasters = new Map<number, { raster: Raster; rasterMs: number }>();
    const frameRate = stream.getVideoTracks()[0]?.getSettings().frameRate;
    let emit: (frame: HandFrame) => void = () => undefined;
    let cancel: () => void = () => undefined;
    const receive = (result: TrackingResult) => {
      if (signal.aborted || video.srcObject !== stream) return;
      const { t, raw, ...timing } = result;
      const frame = toHandFrame(raw, t);
      const imageSize: [number, number] = [video.videoWidth, video.videoHeight];
      if (log.active()) log.session().imageSize = imageSize;
      const sample = rasters.get(result.captureId);
      const camera = detected?.registered ? detected.camera : undefined;
      const start = performance.now();
      const refined = sample
        ? vision.process(
            sample.raster,
            cues.process(sample.raster, frame, camera),
            camera,
            localCloud,
          )
        : frame;
      const { opticalFlowMs, silhouetteMs } = cues.timing();
      const cueMs = performance.now() - start - opticalFlowMs - silhouetteMs;
      publish({
        kind: "camera",
        frame: { ...refined, atMs: log.time(t) },
        imageSize,
        raw,
        ...timing,
        frameRate,
        workerEnqueueMs: log.time(result.workerEnqueueMs),
        workerStartMs: log.time(result.workerStartMs),
        workerPublishMs: log.time(result.workerPublishMs),
        mainReceiveMs: log.time(result.mainReceiveMs),
        inferenceMs: log.time(result.workerStartMs),
        estimatedTime: result.timestampSource !== "capture",
        ...(sample && {
          rasterMs: sample.rasterMs,
          opticalFlowMs,
          silhouetteMs,
          cueMs,
        }),
      });
      if (sample) {
        const registered = detected?.registered ? detected.camera : undefined;
        roomShot = { raster: sample.raster, camera: registered };
        if (localCloud || instantDepth())
          void observations.submit(
            sample.raster,
            refined,
            registered,
            detected,
          );
      }
      video.dataset["frameMs"] = String(Math.round(result.detectMs));
      video.dataset["inferenceSize"] = result.inferenceSize.join("x");
      latest = frame;
      emit(frame);
    };
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    const tracker = await openTracker(base, receive, () => {
      cancel();
      release();
      cameraReady?.(false);
    });
    if (signal.aborted) {
      tracker.close();
      signal.throwIfAborted();
    }
    observations = makeObservations(
      browserOnly ? liveDepth.infer : loopback ? inferDepth : undefined,
      debug,
      observations.refreshMode(),
    );
    function offer(now: number, meta?: VideoFrameCallbackMetadata) {
      const t = meta?.captureTime ?? meta?.presentationTime ?? now;
      const stamp: FrameStamp = {
        captureId: ++captureId,
        t,
        sourceTimestampMs: (meta?.mediaTime ?? video.currentTime) * 1000,
        timestampSource: meta
          ? meta.captureTime === undefined
            ? "presentation"
            : "capture"
          : "callback",
        presentedFrames: meta?.presentedFrames,
      };
      const start = performance.now();
      const raster = rasterDue(start) ? capture(video) : undefined;
      if (raster) {
        rasters.set(captureId, { raster, rasterMs: performance.now() - start });
        rasters.delete(captureId - 4);
      }
      tracker.offer(video, stamp);
    }
    const timestamp: VideoFrameRequestCallback = (now, meta) => {
      if (signal.aborted || video.srcObject !== stream) return;
      const id = video.requestVideoFrameCallback(timestamp);
      cancel = () => {
        video.cancelVideoFrameCallback(id);
      };
      if (log.active())
        log.add({
          kind: "videoFrame",
          t: log.time(meta.captureTime ?? meta.presentationTime),
          estimatedTime: meta.captureTime === undefined,
          presentationMs: log.time(meta.presentationTime),
          mediaTime: meta.mediaTime,
          presentedFrames: meta.presentedFrames,
        });
      offer(now, meta);
    };
    let previous = -1;
    function fallback(now: number) {
      const id = requestAnimationFrame(fallback);
      cancel = () => {
        cancelAnimationFrame(id);
      };
      if (video.currentTime === previous || video.readyState < 2) return;
      previous = video.currentTime;
      offer(now);
    }
    return {
      subscribe(listener) {
        emit = listener;
        if (typeof video.requestVideoFrameCallback !== "function") {
          fallback(performance.now());
          return;
        }
        const id = video.requestVideoFrameCallback(timestamp);
        cancel = () => {
          video.cancelVideoFrameCallback(id);
        };
      },
      detect: (now) => latest ?? { atMs: now, hands: [] },
      close: () => {
        cancel();
        tracker.close();
        roomShot = roomBackground = undefined;
        cues.reset();
        vision.reset();
        observations.reset();
        release();
      },
    };
  } catch {
    release();
    throw new CameraFailure("model");
  }
}

interface CameraPanel {
  reset: (keepBaseline: boolean) => void;
  note: (pitch: number, frame: HandFrame | null) => void;
  calibrated: (ready: boolean) => void;
  settingUp: () => boolean;
  detection: () => Detection | null;
  render: (view: CheckView) => void;
  video: HTMLVideoElement;
}

function buildCameraPanel(
  container: HTMLElement,
  resetHands: () => void,
): CameraPanel {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.width = CAMERA_WIDTH;
  video.height = CAMERA_HEIGHT;
  video.setAttribute("aria-label", pl.camera.previewLabel);
  const dots = document.createElement("canvas");
  dots.width = CAMERA_WIDTH;
  dots.height = CAMERA_HEIGHT;
  const preview = document.createElement("div");
  preview.className = "preview";
  preview.append(video, dots);
  const toggle = document.createElement("button");
  toggle.dataset["id"] = "camera-toggle";
  function showPreview(show: boolean) {
    preview.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
    toggle.textContent = preview.hidden
      ? pl.camera.showPreview
      : pl.camera.hidePreview;
  }
  let ready = false;
  let preference: boolean | null = null;
  toggle.addEventListener("click", () => {
    preference = Boolean(preview.hidden);
    showPreview(preference);
  });
  const message = document.createElement("p");
  message.dataset["id"] = "camera-message";
  const feedback = document.createElement("p");
  feedback.dataset["id"] = "camera-feedback";
  const title = document.createElement("h2");
  title.textContent = pl.camera.setup;
  const skip = document.createElement("button");
  skip.textContent = pl.camera.skip;
  const next = document.createElement("button");
  next.textContent = pl.camera.next;
  container.replaceChildren(
    title,
    preview,
    toggle,
    message,
    feedback,
    skip,
    next,
  );
  const context = dots.getContext("2d");
  const sample = document.createElement("canvas");
  sample.width = CAMERA_WIDTH;
  sample.height = CAMERA_HEIGHT;
  const reader = sample.getContext("2d", { willReadFrequently: true });
  let last: Detection | null = null;
  let baseline: Detection | null = null;
  let worker: Worker | null = null;
  let busy = false;
  let drift = driftMonitor(),
    far = false;
  let runs = 0,
    ms = 0;
  let setup = false,
    active = false,
    accepted = false;
  let due = 0;
  let scanned = 0;
  let confirm = false;
  let blocked = false;
  let prompt = "";
  Object.assign(window, {
    __keyboardDetection: () => ({
      result: last,
      ms,
      runs,
      residual: mapping.error,
      guidance: message.textContent,
    }),
  });
  function guidance() {
    if (detected?.registered || hasKeyboard(last)) return "good";
    return last?.guidance ?? "missing";
  }
  function controls(on: boolean) {
    container.classList.toggle("setup", on);
    setup = on;
    title.hidden = skip.hidden = !on;
    next.hidden = !on || guidance() !== "good";
  }
  function finish(use: boolean) {
    accepted = use;
    confirm = use;
    baseline = hasKeyboard(last) || last?.tags?.length ? last : null;
    due = performance.now() + 500;
    if (confirm) setTimeout(scan, 510);
    controls(false);
    resetHands();
    cameraReady?.(true);
    message.textContent = prompt;
    context?.clearRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
  }
  skip.onclick = () => {
    finish(false);
  };
  next.onclick = () => {
    finish(true);
  };
  function startWorker() {
    const detector = new Worker(
      new URL("./camera/detection-worker.ts", import.meta.url),
      { type: "module" },
    );
    detector.onmessage = ({
      data,
    }: MessageEvent<{ result: Detection; ms: number }>) => {
      busy = false;
      runs++;
      ms = data.ms;
      last = data.result;
      publish({
        kind: "keyboard",
        t: log.time(scanned),
        result: last,
        mirrored: true,
        imageSize: [sample.width, sample.height],
        tagSize,
        blocked,
      });
      next.hidden = !setup || guidance() !== "good";
    };
    detector.onerror = () => {
      busy = false;
      last = null;
    };
    return detector;
  }
  function warning() {
    if (detected?.poseSource === "aruco") return "";
    if (!ready) return prompt;
    if (detected?.registered) return "";
    if (far) return pl.camera.adjust;
    if (!last) return "";
    if (!hasKeyboard(last)) return pl.camera.guidance[last.guidance];
    return baseline?.found && last.found && moved(baseline, last)
      ? pl.camera.adjust
      : "";
  }
  function scan() {
    const wanted = scanWanted({
      setup,
      confirm,
      free: lab === "free" && runs < 3,
      fast,
      ready,
      browserOnly,
      registered: Boolean(detected?.registered),
    });
    if (!wanted) return;
    if (
      !active ||
      typeof Worker === "undefined" ||
      !reader ||
      video.readyState < 2 ||
      performance.now() < due ||
      busy
    )
      return;
    scanned = performance.now();
    confirm = false;
    due = scanned + 500;
    blocked = !setup && Boolean(latest?.hands.length);
    if (
      sample.width !== video.videoWidth ||
      sample.height !== video.videoHeight
    ) {
      sample.width = video.videoWidth;
      sample.height = video.videoHeight;
      preview.style.aspectRatio = `${String(sample.width)} / ${String(sample.height)}`;
    }
    worker ??= startWorker();
    busy = true;
    if (
      typeof OffscreenCanvas !== "undefined" &&
      typeof createImageBitmap === "function"
    ) {
      const target = worker;
      void createImageBitmap(video)
        .then((image) => {
          if (target === worker) target.postMessage(image, [image]);
          else image.close();
        })
        .catch(() => {
          if (target === worker) busy = false;
        });
      return;
    }
    if (!setup) {
      busy = false;
      return;
    }
    reader.drawImage(video, 0, 0);
    const image = reader.getImageData(0, 0, sample.width, sample.height);
    worker.postMessage(image, [image.data.buffer]);
  }
  video.addEventListener("loadeddata", scan);
  video.addEventListener("timeupdate", scan);
  return {
    reset: (keepBaseline) => {
      worker?.terminate();
      worker = null;
      busy = far = ready = false;
      drift = driftMonitor();
      if (!keepBaseline) {
        last = baseline = null;
        accepted = false;
        due = 0;
      }
    },
    note: (pitch, frame) => {
      if (ready) far = drift(pitch, frame, mapping);
    },
    calibrated: (on) => {
      if (ready === on) return;
      far = false;
      drift = driftMonitor();
      ready = on;
      showPreview(preference ?? !ready);
    },
    settingUp: () => setup,
    detection: () => (accepted ? baseline : null),
    video,
    render: (view) => {
      if (active !== view.visible) {
        active = view.visible;
        worker?.terminate();
        worker = null;
        busy = far = false;
        runs = ms = 0;
        confirm = false;
        baseline = null;
        drift = driftMonitor();
        ready = false;
        preference = null;
        toggle.hidden = false;
        showPreview(active);
        accepted = false;
        last = null;
        due = 0;
        controls(
          active &&
            lab !== "free" &&
            !(initialView && (synthetic || localCloud)),
        );
      }
      prompt = view.message ?? "";
      if (lab && prompt === pl.camera.calibrateLow) prompt = "";
      if (Object.values(pl.camera.errors).some((text) => text === prompt)) {
        cameraReady?.(false);
        controls(false);
        showPreview(false);
        toggle.hidden = true;
      }
      container.hidden = !view.visible;
      if (active) scan();
      message.textContent = setup ? pl.camera.guidance[guidance()] : warning();
      const scanning = !synthetic && !setup && detected?.scanning;
      feedback.textContent =
        view.feedback?.text ?? (scanning ? pl.camera.scan : "");
      if (view.feedback) feedback.dataset["kind"] = view.feedback.kind;
      else delete feedback.dataset["kind"];
      if (context === null || preview.hidden) return;
      context.clearRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
      if (setup && last?.found) {
        context.beginPath();
        for (const p of last.corners) {
          const uv = imagePoint(last, p);
          context.lineTo(uv.x * CAMERA_WIDTH, uv.y * CAMERA_HEIGHT);
        }
        context.closePath();
        context.strokeStyle = "#36ff77";
        context.lineWidth = 2;
        context.stroke();
      }
      for (const tag of last?.tags ?? []) {
        context.strokeStyle = context.fillStyle = "#ffca28";
        context.lineWidth = 1.5;
        context.beginPath();
        for (const p of tag.corners)
          context.lineTo(p.x * CAMERA_WIDTH, p.y * CAMERA_HEIGHT);
        context.closePath();
        context.stroke();
        const corner = tag.corners[0];
        context.font = "bold 13px system-ui";
        if (corner)
          context.fillText(
            String(tag.id),
            corner.x * CAMERA_WIDTH,
            corner.y * CAMERA_HEIGHT + 14,
          );
      }
      for (const dot of view.dots) {
        context.fillStyle = FINGER_COLOURS[dot.finger - 1] ?? "#fff";
        context.beginPath();
        context.arc(
          dot.x * CAMERA_WIDTH,
          dot.y * CAMERA_HEIGHT,
          DOT_RADIUS,
          0,
          Math.PI * 2,
        );
        context.fill();
        context.fillStyle = "#fff";
        context.font = "bold 13px system-ui";
        context.fillText(
          String(dot.finger),
          dot.x * CAMERA_WIDTH + 4,
          dot.y * CAMERA_HEIGHT - 4,
        );
      }
    },
  };
}

function browserSchedule(run: () => void, ms: number): () => void {
  const id = setTimeout(run, ms);
  return () => {
    clearTimeout(id);
  };
}

function buildFingerCheck(container: HTMLElement) {
  const panel = buildCameraPanel(container, () => {
    const keyboard = panel.detection();
    reset(true);
    if (keyboard)
      publish({
        kind: "keyboard",
        t: log.time(),
        result: keyboard,
        mirrored: true,
        imageSize: [panel.video.videoWidth, panel.video.videoHeight],
        tagSize,
      });
  });
  let session: AbortController | null = null;
  function reset(keepBaseline = false) {
    latest = null;
    cues.reset();
    mapping = keyboardMap(null, null);
    panel.reset(keepBaseline);
    check.reset?.();
    publish({ kind: "reset", t: log.time() });
  }
  const check = createFingerCheck({
    assigned: (pitch) => {
      const d = detected?.held.find((d) => d.pitch === pitch);
      return d ? confident(d, controls.threshold).chosen : null;
    },
    onCalibration: (cal) => {
      if (log.active())
        log.add({ kind: "calibration", t: log.time(), value: cal });
      panel.calibrated(cal !== null);
      mapping = keyboardMap(detected?.calibration ?? cal, panel.detection());
    },
    open: async () => {
      session = new AbortController();
      liveVideo = panel.video;
      const source = await openSource(panel.video, session.signal);
      return {
        ...source,
        detect: (now) => {
          latest = source.detect(now);
          if (synthetic)
            publish({
              kind: "camera",
              frame: { ...latest, atMs: log.time(latest.atMs) },
              estimatedTime: false,
            });
          return latest;
        },
      };
    },
    clock: { now: () => performance.now() },
    schedule: browserSchedule,
    render: panel.render,
  });
  return {
    ...check,
    reset,
    stop: () => {
      check.stop();
      session?.abort();
      session = null;
      if (log.active()) publish({ kind: "reset", t: log.time() });
      else resetDetection();
      latest = null;
      mapping = keyboardMap(null, null);
    },
    press: (...args: Parameters<FingerCheck["press"]>) => {
      if (panel.settingUp()) return;
      panel.note(args[0], check.closest?.(args[2]) ?? null);
      check.press(...args);
    },
  };
}

interface Panel {
  show: (view: MonitorView | null) => void;
}

function buildPanel(
  container: HTMLElement,
  onAction: (action: AppAction) => void,
): Panel {
  const title = document.createElement("h2");
  const ports = document.createElement("p");
  const channel = document.createElement("p");
  const status = document.createElement("p");
  const list = document.createElement("pre");
  const buttons = new Map<string, HTMLButtonElement>();
  for (const action of ["record", "stop", "download"] as const) {
    const button = document.createElement("button");
    button.dataset["id"] = action;
    button.addEventListener("click", () => {
      onAction(action);
    });
    buttons.set(action, button);
  }
  container.replaceChildren(
    title,
    ports,
    channel,
    status,
    ...buttons.values(),
    list,
  );
  return {
    show: (view) => {
      container.hidden = view === null;
      if (view === null) return;
      title.textContent = view.title;
      ports.textContent = view.ports;
      channel.textContent = view.channel;
      status.textContent = view.status ?? "";
      list.textContent = view.lines.join("\n");
      for (const item of view.buttons) {
        const button = buttons.get(item.action);
        if (!button) continue;
        button.textContent = item.label;
        button.disabled = !item.enabled;
      }
    },
  };
}

function downloadText(filename: string, text: string): void {
  downloadBlob(filename, new Blob([text], { type: "application/json" }));
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function wireMonitorShortcut(app: { dispatch: (a: AppAction) => void }): void {
  window.addEventListener("keydown", (event) => {
    if (!isMonitorShortcut(event)) return;
    event.preventDefault();
    app.dispatch("toggleMonitor");
  });
}

const TOAST_MS = 2200;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showToast(text: string): void {
  const box = document.getElementById("midi-toast");
  if (!box) return;
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, TOAST_MS);
}

function start(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  keyboard: HTMLElement,
  monitorBox: HTMLElement,
  handBox: HTMLElement,
  cameraBox: HTMLElement,
  songs: readonly Song[],
): void {
  const bus = createBus();
  logNotes(bus);
  const input = createKeyboardInput(bus.emit);
  const keyboardView = buildKeyboard(keyboard, input);
  const stage = buildGameStage(canvas, (nowMs) => app.frame(nowMs));
  let keyboardWanted = false;
  let handVisible = false;
  let playing = false;
  const applyKeyboard = (): void => {
    keyboard.hidden =
      lab !== "live" && !keyboardShown(keyboardWanted, handVisible);
    stage.show(playing && !handVisible);
  };
  const handStage = buildHandStage(
    handBox,
    input,
    (nowMs) => app.frame(nowMs),
    (visible) => {
      handVisible = visible;
      if (
        handBox.dataset["state"] === "unavailable" &&
        !loadOptions(localStorage).cameraCheck
      )
        check.stop();
      applyKeyboard();
    },
  );
  const link = connectKeyboard(bus, {
    mark: (pitch, mark, on) => {
      keyboardView.mark(pitch, mark, on);
      handStage.mark(pitch, mark, on);
    },
  });
  wireComputerKeys(bus);
  window.addEventListener("blur", input.releaseAll);
  const panel = buildPanel(monitorBox, (action) => {
    app.dispatch(action);
  });
  const check = buildFingerCheck(cameraBox);
  document.body.classList.toggle("fixture", synthetic);
  highlight = (pitches) => {
    for (const pitch of liveTargets) {
      keyboardView.mark(pitch, "target", false);
      handStage.mark(pitch, "target", false);
    }
    liveTargets = pitches;
    for (const pitch of liveTargets) {
      keyboardView.mark(pitch, "target", true);
      handStage.mark(pitch, "target", true);
    }
  };
  function reviewKeys(pitches: number[]) {
    if (lab !== "review") return;
    for (const pitch of reviewed) {
      if (pitches.includes(pitch)) continue;
      reviewed.delete(pitch);
      handStage.mark(pitch, "pressed", false);
    }
    for (const pitch of pitches) {
      if (reviewed.has(pitch)) continue;
      reviewed.add(pitch);
      handStage.mark(pitch, "pressed", true);
    }
  }
  function setLab(mode: Lab) {
    if (playing) return false;
    highlight([]);
    if (lab === "live" || lab === "free") check.stop();
    reviewKeys([]);
    lab = mode;
    document.body.dataset["lab"] = lab ?? "";
    root.hidden = lab !== null;
    handStage.setCue(null);
    handStage.show(lab !== null);
    applyKeyboard();
    if (lab === "live" || lab === "free") check.start({ low: 60, high: 84 });
    return true;
  }
  let toggleDebugSession: (() => void) | undefined;
  const ensureSession = (): (() => void) => {
    toggleDebugSession ??= sessionControls(
      monitorBox,
      setLab,
      reviewKeys,
      check.reset,
    );
    return toggleDebugSession;
  };
  if (debug) ensureSession();
  syncRecordingFlag();
  const togglePositioning = (): void => {
    const active = lab === "free" || lab === "live";
    if (!setLab(active ? null : "free")) return;
    showToast(
      active ? pl.midiToast.positioningOff : pl.midiToast.positioningOn,
    );
  };
  const toggleRecording = (): void => {
    const starting = !log.active();
    if (toggleDebugSession) toggleDebugSession();
    else if (starting) log.start();
    else log.stop();
    syncRecordingFlag();
    showToast(starting ? pl.midiToast.recordingOn : pl.midiToast.recordingOff);
  };
  const app = createApp({
    browserOnly: fast,
    onToast: showToast,
    onControl: (command) => {
      if (command === "togglePositioning") togglePositioning();
      else toggleRecording();
    },
    debug,
    renderMonitor: panel.show,
    download: downloadText,
    fetch: (url, init) => fetch(url, init),
    schedule: browserSchedule,
    requestMidi: offline ? null : midiRequester(),
    storage: localStorage,
    songs,
    synth: browserSynth(),
    clock: { now: () => performance.now() },
    bus,
    onMidiIn: (count) => {
      root.dataset["midiIn"] = String(count);
    },
    onRawNote: (bytes, stamp, rawStamp, dispatch, updated) => {
      const stamped = rawStamp === undefined ? {} : { timeStamp: rawStamp };
      if (lab === "review") return;
      const message = parseMessage(bytes);
      if (message.kind === "other") {
        if (log.active())
          log.add({
            kind: "midiRaw",
            event: { t: log.time(stamp), data: [...bytes], ...stamped },
          });
        return;
      }
      if (synthetic) check.closest?.(stamp);
      publish({
        kind: "midi",
        message,
        midiDispatchMs: log.time(dispatch),
        keyStateUpdatedMs:
          updated === undefined ? undefined : log.time(updated),
        event: { t: log.time(stamp), data: [...bytes], ...stamped },
      });
    },
    onSound: (source, data, stamp) => {
      if (log.active())
        log.add({
          kind: "sound",
          source,
          t: log.time(stamp),
          data: [...data],
          message: parseMessage(data),
        });
    },
    onTarget: link.setTargets,
    onHand: (next) => {
      handStage.setCue(next);
    },
    check,
    trackHands,
    onNoteIndex: (index) => {
      root.dataset["noteIndex"] = String(index);
    },
    render: (view) => {
      playing = view.screen === "play";
      handStage.show(lab !== null || view.handView);
      keyboardWanted = view.keyboardVisible;
      applyKeyboard();
      drawView(
        root,
        view,
        (action) => {
          app.dispatch(action);
        },
        () => {
          startDemo(canvas, root);
        },
        {
          onSong: (id) => {
            app.selectSong(id);
          },
          onMode: (mode) => {
            app.setMode(mode);
          },
          onSpeed: (percent) => {
            app.setSpeed(percent);
          },
          onHints: (on) => {
            app.setHints(on);
          },
          onHandView: (on) => {
            app.setHandView(on);
          },
          onFingering: (method) => {
            app.setFingering(method);
          },
          onCameraCheck: (on) => {
            app.setCameraCheck(on);
          },
          onSound: (program) => {
            app.setProgram(program);
          },
          onTree: (on) => {
            app.setTree(on);
          },
          onTreeAddress: (text) => {
            app.setTreeAddress(text);
          },
          onTreeCheck: (text) => {
            app.checkTree(text);
          },
          onMidiControls: (on) => {
            app.setMidiControls(on);
          },
          onAction: (action) => {
            app.dispatch(action);
          },
          onRecordTest: () => {
            ensureSession();
            app.dispatch("toggleMonitor");
          },
        },
      );
    },
  });
  announceCamera = () => {
    app.setCameraAvailable(true);
  };
  wireMonitorShortcut(app);
  const cameraCheck = offline
    ? Promise.resolve()
    : hasCamera().then((found) => {
        cameraFound = found;
        app.setCameraAvailable(found);
        if (found && log.active() && !lab && !cameraStream) setLab("free");
      });
  setInterval(() => {
    app.tick();
  }, TICK_MS);
  if (initialView)
    void cameraCheck.then(() => app.start(query.get("song") ?? songs[0]?.id));
  else void app.start();
}

const root = document.getElementById("app");
const stage = document.getElementById("stage");
const keyboard = document.getElementById("keyboard");
const monitorBox = document.getElementById("monitor");
const handBox = document.getElementById("hand");
const cameraBox = document.getElementById("camera");

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return response.text();
}

function showNoSongs(root: HTMLElement): void {
  const retry = document.createElement("button");
  retry.textContent = pl.noSongs.retry;
  retry.style.cssText = "min-height:64px;min-width:64px;font-size:20px";
  retry.addEventListener("click", () => {
    location.reload();
  });
  root.replaceChildren(makeText("p", "no-songs", pl.noSongs.message), retry);
}

async function boot(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  keyboard: HTMLElement,
  monitorBox: HTMLElement,
  handBox: HTMLElement,
  cameraBox: HTMLElement,
): Promise<void> {
  const { songs, errors } = await loadSongs(
    fetchText,
    import.meta.env.BASE_URL,
  );
  for (const error of errors) console.error(`Song skipped. ${error}`);
  if (songs.length === 0) showNoSongs(root);
  else start(root, canvas, keyboard, monitorBox, handBox, cameraBox, songs);
}

if (
  root &&
  keyboard &&
  monitorBox &&
  handBox &&
  cameraBox &&
  stage instanceof HTMLCanvasElement
) {
  void boot(root, stage, keyboard, monitorBox, handBox, cameraBox);
}
