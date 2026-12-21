import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import {
  initial,
  register,
  step,
  type State,
} from "../packages/core/src/game.ts";
import {
  createRoomRenderer,
  createStageRenderer,
  createTextRenderer,
  projectScene,
  readoutParts,
  type Renderer,
  type Scene,
} from "../apps/game/src/renderers/index.ts";

const catalog = register(base, market);
const checksum = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const ROOM_PROPS = [
  "window",
  "door",
  "desk",
  "monitor",
  "chair",
  "bed",
  "rug",
  "lamp",
  "plant",
  "cashJar",
] as const;

class FakeElement {
  tagName: string;
  className = "";
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  style: Record<string, unknown>;
  clientWidth = 640;
  clientHeight = 360;
  private text = "";
  private listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  constructor(tagName: string) {
    this.tagName = tagName;
    this.style = {
      setProperty: (name: string, value: string) => {
        this.style[name] = value;
      },
    };
  }
  set textContent(value: string) {
    this.text = String(value);
  }
  get textContent(): string {
    if (!this.children.length) return this.text;
    return this.children.map((child) => child.textContent).join("\n");
  }
  appendChild(child: FakeElement) {
    if (child.parent) child.remove();
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(type: string, listener: (event: FakeEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, listener: (event: FakeEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item !== listener),
    );
  }
  dispatchEvent(event: FakeEvent) {
    for (const listener of this.listeners.get(event.type) ?? [])
      listener(event);
    return true;
  }
}

type FakeEvent = { type: string; preventDefault?: () => void };

class FakeRaf {
  nextId = 1;
  callbacks = new Map<number, FrameRequestCallback>();
  requested: number[] = [];
  cancelled: number[] = [];
  requestAnimationFrame = (callback: FrameRequestCallback) => {
    const id = this.nextId++;
    this.callbacks.set(id, callback);
    this.requested.push(id);
    return id;
  };
  cancelAnimationFrame = (id: number) => {
    this.cancelled.push(id);
    this.callbacks.delete(id);
  };
  step(time: number) {
    const pending = [...this.callbacks.entries()];
    this.callbacks.clear();
    for (const [, callback] of pending) callback(time);
  }
}

class FakeDocument {
  head = new FakeElement("head");
  body = new FakeElement("body");
  raf = new FakeRaf();
  createdTags: string[] = [];
  reducedMotionPreferred = false;
  defaultView = {
    devicePixelRatio: 1,
    requestAnimationFrame: this.raf.requestAnimationFrame,
    cancelAnimationFrame: this.raf.cancelAnimationFrame,
    matchMedia: (query: string) => ({
      matches:
        this.reducedMotionPreferred && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  };
  createElement(tagName: string) {
    this.createdTags.push(tagName);
    return new FakeElement(tagName);
  }
}

function byAttr(
  root: FakeElement,
  name: string,
  value: string,
): FakeElement | undefined {
  if (root.getAttribute(name) === value) return root;
  for (const child of root.children) {
    const found = byAttr(child, name, value);
    if (found) return found;
  }
  return undefined;
}

function findByTag(
  root: FakeElement,
  tagName: string,
): FakeElement | undefined {
  if (root.tagName === tagName) return root;
  for (const child of root.children) {
    const found = findByTag(child, tagName);
    if (found) return found;
  }
  return undefined;
}

function readout(root: FakeElement) {
  const text = (key: string) => byAttr(root, "data-scene", key)?.textContent;
  return { day: text("day"), cash: text("cash"), staff: text("staff") };
}

function nightState(): State {
  let state = initial(42);
  for (let index = 0; index < 3; index += 1)
    state = step(state, { type: "day" }, catalog);
  return state;
}

function playedState(): State {
  let state = initial(42);
  state = step(state, { type: "pick", id: "base.cafe" }, catalog);
  state = step(state, { type: "day" }, catalog);
  state = step(state, { type: "day" }, catalog);
  state = step(
    state,
    { type: "deliver", id: "base.cafe", version: "starter-1" },
    catalog,
  );
  return state;
}

function fakeWebGL() {
  const state = {
    created: 0,
    disposed: 0,
    renders: [] as Array<{ scene: THREE.Scene; camera: THREE.Camera }>,
    sizes: [] as Array<[number, number]>,
    scene: null as THREE.Scene | null,
    camera: null as THREE.Camera | null,
  };
  const factory = (
    _three: typeof THREE,
    canvas: HTMLCanvasElement,
  ): {
    domElement: HTMLCanvasElement;
    shadowMap: { enabled: boolean };
    setPixelRatio: (ratio: number) => void;
    setSize: (width: number, height: number, updateStyle?: boolean) => void;
    render: (scene: THREE.Scene, camera: THREE.Camera) => void;
    dispose: () => void;
  } => {
    state.created += 1;
    return {
      domElement: canvas,
      shadowMap: { enabled: false },
      setPixelRatio() {},
      setSize(width: number, height: number) {
        state.sizes.push([width, height]);
      },
      render(scene: THREE.Scene, camera: THREE.Camera) {
        state.renders.push({ scene, camera });
        state.scene = scene;
        state.camera = camera;
      },
      dispose() {
        state.disposed += 1;
      },
    };
  };
  return { state, factory };
}

test("scene projection adds frozen agent, delivery, prop and day-mood hints", () => {
  const catalogEntry = catalog.get("base.cafe");
  assert.ok(catalogEntry);
  const start = initial(42);
  const first = projectScene(start, catalog);
  assert.deepEqual([...first.props], ROOM_PROPS);
  assert.equal(Object.isFrozen(first.props), true);
  assert.equal(Object.isFrozen(first.agents), true);
  assert.equal(Object.isFrozen(first.agents[0]), true);
  assert.deepEqual(first.agents, [
    {
      id: "stf_founder",
      name: "Avery Chen",
      role: "generalist",
      state: "relaxing",
      station: "breakroom",
    },
  ]);
  assert.equal(first.latestDelivery, null);
  assert.equal(first.dayMood, "morning");
  assert.equal(first.dayMood, first.ambient);
  assert.deepEqual(
    [...first.anchors],
    ["window", "plant", "desk", "monitor", "seat"],
  );

  let state = step(start, { type: "pick", id: "base.cafe" }, catalog);
  let scene = projectScene(state, catalog);
  assert.equal(scene.activity, "working");
  assert.equal(scene.agents[0].state, "working");
  assert.equal(scene.agents[0].station, "desk");
  assert.equal(scene.latestDelivery, null);

  state = step(state, { type: "day" }, catalog);
  state = step(state, { type: "day" }, catalog);
  scene = projectScene(state, catalog);
  assert.equal(scene.activity, "ready");
  assert.equal(scene.agents[0].state, "waiting");
  assert.equal(scene.agents[0].station, "hold");
  assert.equal(scene.dayMood, "evening");

  state = step(
    state,
    { type: "deliver", id: "base.cafe", version: "starter-1" },
    catalog,
  );
  scene = projectScene(state, catalog);
  assert.equal(scene.activity, "between");
  assert.equal(scene.agents[0].state, "relaxing");
  assert.equal(scene.agents[0].station, "breakroom");
  assert.deepEqual(scene.latestDelivery, {
    projectId: "base.cafe",
    title: catalogEntry.title,
    client: catalogEntry.client,
  });
  assert.equal(Object.isFrozen(scene.latestDelivery), true);
  assert.equal(scene.dayMood, "evening");

  const night = projectScene(nightState(), catalog);
  assert.equal(night.dayMood, "night");
  const hidden = projectScene(initial(1), catalog, [
    {
      id: "stf_founder",
      name: "Avery Chen",
      role: "generalist",
      present: false,
    },
    { id: "stf_designer", name: "Mara Vale", role: "designer" },
  ]);
  assert.deepEqual(
    hidden.agents.map((agent) => agent.id),
    ["stf_designer"],
  );
});

test("Three.js stage builds a procedural toy room and an identical readout", () => {
  const state = playedState();
  const scene = projectScene(state, catalog);
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: fake.factory,
    reducedMotion: true,
  });
  assert.equal(stage.kind, "stage");
  assert.throws(() => stage.render(scene), /mount\(\) first/);

  const before = checksum(state);
  stage.mount(container as unknown as HTMLElement);
  assert.equal(container.children.length, 1);
  const root = container.children[0];
  assert.equal(root.getAttribute("data-renderer"), "stage");
  assert.equal(root.getAttribute("data-reduced-motion"), "true");
  assert.ok((root.getAttribute("aria-label") ?? "").includes("Bedroom"));
  assert.equal(doc.head.children.length, 1);
  assert.equal(doc.head.children[0].tagName, "style");
  assert.equal(
    doc.head.children[0].getAttribute("data-renderer-style"),
    "stage",
  );
  assert.throws(
    () => stage.mount(container as unknown as HTMLElement),
    /already mounted/,
  );

  stage.render(scene);
  assert.equal(checksum(state), before, "rendering never mutates state");
  assert.deepEqual(readout(root), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });
  assert.equal(
    byAttr(root, "data-scene", "activity")?.textContent,
    readoutParts(scene).activity,
  );
  assert.equal(
    byAttr(root, "data-scene", "ambient")?.textContent,
    readoutParts(scene).ambient,
  );
  assert.equal(root.getAttribute("data-day"), "3");
  assert.equal(root.getAttribute("data-activity"), "between");
  assert.equal(root.getAttribute("data-ambient"), "evening");
  assert.equal(root.getAttribute("data-staff-present"), "1");

  assert.ok(fake.state.renders.length >= 1);
  const glScene = fake.state.scene;
  const camera = fake.state.camera;
  assert.ok(glScene);
  assert.ok(camera);
  assert.equal(glScene.getObjectByName("shipped-0")?.visible, true);
  assert.equal(glScene.getObjectByName("shipped-1")?.visible, false);
  assert.equal((camera as THREE.OrthographicCamera).isOrthographicCamera, true);
  assert.ok(glScene.background instanceof THREE.Color);
  for (const name of ROOM_PROPS) {
    assert.ok(glScene.getObjectByName(name), `scene has ${name}`);
  }
  assert.ok(glScene.getObjectByName("sky"));
  assert.ok(glScene.getObjectByName("cloud-0"));
  for (let index = 0; index < 3; index += 1) {
    assert.ok(glScene.getObjectByName(`cloud-${index}`));
  }

  let meshes = 0;
  glScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes += 1;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      assert.equal(
        (material as THREE.MeshStandardMaterial).map ?? undefined,
        undefined,
        "procedural materials carry no texture maps",
      );
    }
  });
  assert.ok(meshes >= 20, `room is built from primitives (${meshes} meshes)`);
  assert.equal(
    doc.createdTags.some((tag) =>
      ["img", "script", "link", "audio", "video", "iframe"].includes(tag),
    ),
    false,
  );

  const room = createRoomRenderer({ document: doc as unknown as Document });
  const roomContainer = doc.createElement("div");
  const text = createTextRenderer({ document: doc as unknown as Document });
  const textContainer = doc.createElement("div");
  room.mount(roomContainer as unknown as HTMLElement);
  text.mount(textContainer as unknown as HTMLElement);
  room.render(scene);
  text.render(scene);
  assert.deepEqual(
    readout(root),
    readout(roomContainer.children[0]),
    "stage and CSS room read the same",
  );
  assert.deepEqual(
    readout(root),
    readout(textContainer.children[0]),
    "stage and text fallback read the same",
  );
  assert.equal(roomContainer.children[0].getAttribute("data-day"), "3");
  assert.equal(
    roomContainer.children[0].getAttribute("data-activity"),
    "between",
  );
  room.dispose();
  text.dispose();

  stage.dispose();
  assert.equal(container.children.length, 0);
  assert.equal(doc.head.children.length, 0);
  assert.equal(
    doc.raf.requested.length,
    0,
    "reduced motion schedules no frames",
  );
  assert.throws(() => stage.render(scene), /mount\(\) first/);
});

test("stage tint follows day mood and cloud motion honours reduced motion", () => {
  const morning = projectScene(initial(1), catalog);
  const night = projectScene(nightState(), catalog);
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: fake.factory,
    reducedMotion: false,
  });
  stage.mount(container as unknown as HTMLElement);
  const root = container.children[0];
  stage.render(morning);
  assert.equal(root.getAttribute("data-reduced-motion"), "false");
  assert.ok(doc.raf.requested.length >= 1);
  const glScene = fake.state.scene;
  assert.ok(glScene);
  const morningTint = (glScene.background as THREE.Color).getHexString();
  const cloud = glScene.getObjectByName("cloud-0");
  assert.ok(cloud);
  const startX = cloud.position.x;
  doc.raf.step(1000);
  const firstX = cloud.position.x;
  assert.notEqual(firstX, startX, "cloud drifts while motion is allowed");
  doc.raf.step(1100);
  assert.notEqual(cloud.position.x, firstX);
  const pending = [...doc.raf.callbacks.keys()];
  assert.ok(pending.length >= 1);

  stage.render(night);
  const nightTint = (glScene.background as THREE.Color).getHexString();
  assert.notEqual(nightTint, morningTint, "night mood repaints the room");
  assert.equal(root.getAttribute("data-ambient"), "night");
  stage.dispose();
  assert.equal(fake.state.disposed, 1);
  assert.ok(
    doc.raf.cancelled.some((id) => pending.includes(id)),
    "pending animation frame is cancelled",
  );
  const requestedAfterDispose = doc.raf.requested.length;
  doc.raf.step(1250);
  assert.equal(doc.raf.requested.length, requestedAfterDispose);

  const stillDoc = new FakeDocument();
  stillDoc.reducedMotionPreferred = true;
  const stillContainer = stillDoc.createElement("div");
  const stillFake = fakeWebGL();
  const stillStage = createStageRenderer({
    document: stillDoc as unknown as Document,
    three: THREE,
    webgl: stillFake.factory,
  });
  stillStage.mount(stillContainer as unknown as HTMLElement);
  stillStage.render(morning);
  assert.equal(
    stillContainer.children[0].getAttribute("data-reduced-motion"),
    "true",
  );
  assert.equal(
    stillDoc.raf.requested.length,
    0,
    "OS reduced-motion preference stops the loop",
  );
  stillStage.dispose();
});

test("stage falls back to CSS room and text when WebGL or Three.js is unavailable", () => {
  const state = playedState();
  const scene = projectScene(state, catalog);
  const before = checksum(state);

  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const noThree = createStageRenderer({
    document: doc as unknown as Document,
    three: null,
    reducedMotion: true,
  });
  noThree.mount(container as unknown as HTMLElement);
  assert.equal(container.children[0].getAttribute("data-renderer"), "room");
  noThree.render(scene);
  assert.deepEqual(readout(container.children[0]), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });
  assert.equal(checksum(state), before);
  noThree.dispose();
  assert.equal(container.children.length, 0);
  assert.equal(doc.head.children.length, 0);

  const noWebglDoc = new FakeDocument();
  const noWebglContainer = noWebglDoc.createElement("div");
  const noWebgl = createStageRenderer({
    document: noWebglDoc as unknown as Document,
    three: THREE,
    webgl: () => {
      throw Error("WebGL unavailable");
    },
    reducedMotion: true,
  });
  noWebgl.mount(noWebglContainer as unknown as HTMLElement);
  assert.equal(
    noWebglContainer.children[0].getAttribute("data-renderer"),
    "room",
  );
  noWebgl.render(scene);
  assert.equal(checksum(state), before);
  assert.deepEqual(readout(noWebglContainer.children[0]), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });
  noWebgl.dispose();
  assert.equal(noWebglDoc.head.children.length, 0);

  const textDoc = new FakeDocument();
  const textContainer = textDoc.createElement("div");
  const textFallback = createStageRenderer({
    document: textDoc as unknown as Document,
    three: null,
    fallback: (): Renderer => {
      throw Error("CSS room unavailable");
    },
    reducedMotion: true,
  });
  textFallback.mount(textContainer as unknown as HTMLElement);
  assert.equal(textContainer.children[0].getAttribute("data-renderer"), "text");
  textFallback.render(scene);
  const textRoot = textContainer.children[0];
  assert.equal(
    byAttr(textRoot, "data-scene", "day")?.textContent,
    "Day 3 · Bedroom",
  );
  assert.equal(byAttr(textRoot, "data-scene", "cash")?.textContent, "$3,350");
  assert.equal(
    byAttr(textRoot, "data-scene", "activity")?.textContent,
    "Between commissions",
  );
  assert.equal(checksum(state), before);
  textFallback.dispose();
  assert.equal(textContainer.children.length, 0);
  assert.equal(textDoc.head.children.length, 0);
});

test("WebGL context loss swaps the stage for the CSS room without losing state", () => {
  const state = playedState();
  const scene = projectScene(state, catalog);
  const night = projectScene(nightState(), catalog);
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: fake.factory,
    reducedMotion: true,
  });
  stage.mount(container as unknown as HTMLElement);
  stage.render(scene);
  const before = checksum(state);
  const root = container.children[0];
  assert.equal(root.getAttribute("data-renderer"), "stage");
  const canvas = findByTag(root, "canvas");
  assert.ok(canvas);

  canvas.dispatchEvent({ type: "webglcontextlost", preventDefault() {} });
  assert.equal(fake.state.disposed, 1);
  assert.equal(container.children.length, 1);
  const fallbackRoot = container.children[0];
  assert.equal(fallbackRoot.getAttribute("data-renderer"), "room");
  assert.deepEqual(readout(fallbackRoot), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });
  assert.equal(findByTag(fallbackRoot, "canvas"), undefined);
  stage.render(night);
  assert.deepEqual(readout(fallbackRoot), {
    day: "Day 4 · Bedroom",
    cash: "$2,500",
    staff: "1 on floor · Avery Chen",
  });
  assert.equal(fallbackRoot.getAttribute("data-day"), "4");
  assert.equal(fallbackRoot.getAttribute("data-activity"), "choosing");
  assert.equal(checksum(state), before);
  stage.dispose();
  assert.equal(container.children.length, 0);
  assert.equal(doc.head.children.length, 0);
});

test("stage loads Three.js lazily and upgrades from the fallback room", async () => {
  const state = playedState();
  const scene = projectScene(state, catalog);
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    webgl: fake.factory,
    reducedMotion: true,
  });
  const before = checksum(state);
  stage.mount(container as unknown as HTMLElement);
  assert.equal(container.children[0].getAttribute("data-renderer"), "room");
  stage.render(scene);
  assert.deepEqual(readout(container.children[0]), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });

  await stage.ready;
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].getAttribute("data-renderer"), "stage");
  assert.ok(fake.state.renders.length >= 1);
  assert.ok(fake.state.scene?.getObjectByName("monitor"));
  assert.deepEqual(readout(container.children[0]), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });
  assert.equal(checksum(state), before);
  stage.dispose();
  assert.equal(container.children.length, 0);
  assert.equal(doc.head.children.length, 0);
});

test("stage preview shows the active production allocation in every renderer", () => {
  let state = initial(42);
  state = step(state, { type: "pick", id: "base.cafe" }, catalog);
  const allocation = {
    id: "rush",
    label: "Rush",
    description: "Crunch to beat the deadline.",
    workPointsPerDay: 20,
    qualityPercent: 80,
    deadlineRiskLabel: "none",
  } as const;
  const scene = projectScene(state, catalog, undefined, allocation);
  assert.equal(Object.isFrozen(scene.allocation), true);
  assert.deepEqual(scene.allocation, allocation);
  assert.equal(
    readoutParts(scene).allocation,
    "Rush · 20 pts/day · quality 80% · deadline risk none",
  );
  assert.equal(
    readoutParts(projectScene(initial(1), catalog)).allocation,
    "No active allocation",
  );

  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: fake.factory,
    reducedMotion: true,
  });
  stage.mount(container as unknown as HTMLElement);
  stage.render(scene);
  const root = container.children[0];
  assert.equal(
    byAttr(root, "data-scene", "allocation")?.textContent,
    "Rush · 20 pts/day · quality 80% · deadline risk none",
  );
  assert.equal(root.getAttribute("data-allocation"), "rush");
  assert.equal(root.getAttribute("data-deadline-risk"), "none");

  const room = createRoomRenderer({ document: doc as unknown as Document });
  const roomContainer = doc.createElement("div");
  room.mount(roomContainer as unknown as HTMLElement);
  room.render(scene);
  assert.equal(
    byAttr(roomContainer.children[0], "data-scene", "allocation")?.textContent,
    readoutParts(scene).allocation,
  );

  const text = createTextRenderer({ document: doc as unknown as Document });
  const textContainer = doc.createElement("div");
  text.mount(textContainer as unknown as HTMLElement);
  text.render(scene);
  assert.equal(
    byAttr(textContainer.children[0], "data-scene", "allocation")?.textContent,
    readoutParts(scene).allocation,
  );

  const changed = projectScene(state, catalog, undefined, {
    ...allocation,
    id: "craft",
    label: "Craft",
    workPointsPerDay: 6,
    qualityPercent: 100,
    deadlineRiskLabel: "high",
  });
  stage.render(changed);
  assert.equal(
    byAttr(root, "data-scene", "allocation")?.textContent,
    "Craft · 6 pts/day · quality 100% · deadline risk high",
  );
  assert.equal(root.getAttribute("data-allocation"), "craft");
  assert.equal(root.getAttribute("data-deadline-risk"), "high");

  room.dispose();
  text.dispose();
  stage.dispose();
});

test("stage renderer source uses procedural primitives without external assets", async () => {
  const source = await readFile(
    new URL("../apps/game/src/renderers/stage.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /TextureLoader|GLTFLoader|fetch\s*\(|https?:\/\//,
    "stage must not load external art or hit the network",
  );
});

test("scene props can omit the plant and the stage hides it until owned", () => {
  const state = playedState();
  const withoutPlant = ROOM_PROPS.filter((prop) => prop !== "plant");
  const hiddenScene = projectScene(
    state,
    catalog,
    undefined,
    null,
    withoutPlant,
  );
  assert.deepEqual([...hiddenScene.props], withoutPlant);
  assert.equal(Object.isFrozen(hiddenScene.props), true);
  assert.throws(
    () =>
      projectScene(state, catalog, undefined, null, [
        ...ROOM_PROPS,
        "plant",
      ] as never),
    /Duplicate room prop/,
  );
  assert.throws(
    () => projectScene(state, catalog, undefined, null, ["cat" as never]),
    /Unknown room prop/,
  );

  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: fake.factory,
    reducedMotion: true,
  });
  stage.mount(container as unknown as HTMLElement);
  stage.render(hiddenScene);
  const glScene = fake.state.scene;
  assert.ok(glScene);
  assert.equal(
    container.children[0].getAttribute("data-props"),
    withoutPlant.join(","),
  );
  const plant = glScene.getObjectByName("plant");
  assert.ok(plant);
  assert.equal(plant.visible, false);

  const shownScene = projectScene(state, catalog);
  stage.render(shownScene);
  assert.equal(
    container.children[0].getAttribute("data-props"),
    ROOM_PROPS.join(","),
  );
  assert.equal(glScene.getObjectByName("plant")?.visible, true);
  stage.dispose();
});
