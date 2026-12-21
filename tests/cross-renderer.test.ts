import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as THREE from "three";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  cashCents,
  newStudio,
  reduceStudio,
  type StudioAction,
  type StudioState,
} from "../packages/core/src/studio.ts";
import type { State } from "../packages/core/src/game.ts";
import {
  artifactInput,
  artifactVersionInput,
} from "../packages/artifacts/src/manifest.ts";
import {
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/starter.ts";
import {
  ROOM_PROPS,
  createRoomRenderer,
  createStageRenderer,
  createTextRenderer,
  projectScene,
  readoutParts,
  type Renderer,
  type Scene,
} from "../apps/game/src/renderers/index.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;
const checksum = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

type FakeEvent = { type: string; preventDefault?: () => void };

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

class FakeRaf {
  nextId = 1;
  callbacks = new Map<number, FrameRequestCallback>();
  requestAnimationFrame = (callback: FrameRequestCallback) => {
    const id = this.nextId++;
    this.callbacks.set(id, callback);
    return id;
  };
  cancelAnimationFrame = (id: number) => {
    this.callbacks.delete(id);
  };
}

class FakeDocument {
  head = new FakeElement("head");
  body = new FakeElement("body");
  raf = new FakeRaf();
  createdTags: string[] = [];
  defaultView = {
    devicePixelRatio: 1,
    requestAnimationFrame: this.raf.requestAnimationFrame,
    cancelAnimationFrame: this.raf.cancelAnimationFrame,
    matchMedia: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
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

function fakeWebGL() {
  const state = {
    disposed: 0,
    scene: null as THREE.Scene | null,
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
  } => ({
    domElement: canvas,
    shadowMap: { enabled: false },
    setPixelRatio() {},
    setSize() {},
    render(scene: THREE.Scene) {
      state.scene = scene;
    },
    dispose() {
      state.disposed += 1;
    },
  });
  return { state, factory };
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
  return {
    day: text("day"),
    cash: text("cash"),
    staff: text("staff"),
    allocation: text("allocation"),
  };
}

function applyStudio(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function attachAction(projectId: string): StudioAction {
  const files = starterForOffer(cafe);
  const checks = checkStarterFiles(files, cafe.tests);
  const artifactId = "art_cafe-1";
  const versionId = "ver_cafe-1-1";
  const version = artifactVersionInput({
    id: versionId,
    artifactId,
    files,
    provenance: {
      source: "starter",
      recipeId: cafe.briefId,
      recipeVersion: "1.0.0",
      packVersions: { base: "1.0.0" },
      model: null,
      jobId: null,
    },
    evidenceRefs: cafe.tests,
  });
  artifactInput({
    id: artifactId,
    title: cafe.title,
    profile: cafe.kind,
    createdAtDay: 1,
    ownerSaveId: "save_main",
  });
  return {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
}

/** Same seed/actions including plant purchase, rush pace, review and delivery. */
function replayStudioActions(seed: number): StudioState {
  let state = newStudio(seed);
  state = applyStudio(state, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
  state = applyStudio(state, { type: "buy_room_prop", propId: "plant" });
  const project = state.projects[0];
  state = applyStudio(state, {
    type: "set_allocation",
    projectId: project.id,
    allocation: "rush",
  });
  state = applyStudio(state, { type: "advance_day" });
  state = applyStudio(state, { type: "advance_day" });
  state = applyStudio(state, attachAction(project.id));
  state = applyStudio(state, {
    type: "approve_review",
    projectId: project.id,
  });
  const approved = state.projects[0];
  return applyStudio(state, {
    type: "deliver",
    projectId: approved.id,
    versionId: approved.approvedVersionId!,
  });
}

function legacySceneState(state: StudioState): State {
  const done = state.projects.filter((item) =>
    ["delivered", "cancelled"].includes(item.status),
  );
  return {
    day: state.day,
    cents: cashCents(state),
    seed: state.seed,
    rngState: state.rngState,
    completed: done.map((item) => item.id),
    active: null,
  };
}

function sceneCatalog(state: StudioState) {
  const map = new Map();
  for (const item of state.projects) {
    map.set(item.id, {
      id: item.id,
      kind: item.kind,
      title: item.title,
      client: item.clientName,
      audience: item.audience,
      goal: item.need,
      tests: [...item.requiredTestIds],
      days: Math.max(1, item.deadlineDay - item.acceptedDay),
      fee: item.feeCents,
    });
  }
  return map;
}

function ownedProps(state: StudioState) {
  return ROOM_PROPS.filter(
    (prop) => prop !== "plant" || state.ownedRoomProps.includes("plant"),
  );
}

function deliveredScene(state: StudioState): Scene {
  return projectScene(
    legacySceneState(state),
    sceneCatalog(state),
    undefined,
    null,
    ownedProps(state),
  );
}

function mountAll(): {
  doc: FakeDocument;
  stageContainer: FakeElement;
  roomContainer: FakeElement;
  textContainer: FakeElement;
  stage: Renderer;
  room: Renderer;
  text: Renderer;
  webgl: ReturnType<typeof fakeWebGL>;
} {
  const doc = new FakeDocument();
  const stageContainer = doc.createElement("div");
  const roomContainer = doc.createElement("div");
  const textContainer = doc.createElement("div");
  const webgl = fakeWebGL();
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl: webgl.factory,
    reducedMotion: true,
  });
  const room = createRoomRenderer({ document: doc as unknown as Document });
  const text = createTextRenderer({ document: doc as unknown as Document });
  stage.mount(stageContainer as unknown as HTMLElement);
  room.mount(roomContainer as unknown as HTMLElement);
  text.mount(textContainer as unknown as HTMLElement);
  return {
    doc,
    stageContainer,
    roomContainer,
    textContainer,
    stage,
    room,
    text,
    webgl,
  };
}

test("same save/actions replay identically and render the same readout in all three renderers", () => {
  const first = replayStudioActions(42);
  const second = replayStudioActions(42);
  assert.equal(checksum(first), checksum(second), "replay is deterministic");
  assert.deepEqual(first.ownedRoomProps, ["plant"]);
  assert.equal(
    first.ledger.filter((e) => e.sourceKey.endsWith(":room:plant:purchase"))
      .length,
    1,
  );
  const before = checksum(first);
  const scene = deliveredScene(first);
  assert.deepEqual([...scene.props], ROOM_PROPS, "owned plant is projected");
  assert.equal(Object.isFrozen(scene), true);

  const {
    doc,
    stageContainer,
    roomContainer,
    textContainer,
    stage,
    room,
    text,
    webgl,
  } = mountAll();
  const stageRoot = stageContainer.children[0];
  stage.render(scene);
  room.render(scene);
  text.render(scene);
  const roomRoot = roomContainer.children[0];
  const textRoot = textContainer.children[0];

  assert.equal(checksum(first), before, "no renderer mutates simulation state");
  assert.equal(checksum(scene), checksum(deliveredScene(second)));
  const stageReadout = readout(stageRoot);
  assert.deepEqual(stageReadout, readout(roomRoot));
  assert.deepEqual(stageReadout, readout(textRoot));
  assert.deepEqual(stageReadout, {
    day: readoutParts(scene).dayLine,
    cash: readoutParts(scene).cash,
    staff: readoutParts(scene).staffLine,
    allocation: readoutParts(scene).allocation,
  });
  for (const root of [stageRoot, roomRoot, textRoot]) {
    assert.equal(root.getAttribute("data-allocation"), "none");
  }
  for (const root of [stageRoot, roomRoot]) {
    assert.equal(root.getAttribute("data-props"), ROOM_PROPS.join(","));
    assert.equal(root.getAttribute("data-staff-present"), "1");
    assert.equal(root.getAttribute("data-activity"), scene.activity);
    assert.equal(root.getAttribute("data-ambient"), scene.ambient);
  }

  // Procedural-only renders: no image/script/link/audio/video/iframe tags.
  const networkTags = ["img", "script", "link", "audio", "video", "iframe"];
  assert.equal(
    doc.createdTags.some((tag) => networkTags.includes(tag)),
    false,
  );
  const glScene = webgl.state.scene;
  assert.ok(glScene);
  assert.equal(glScene.getObjectByName("plant")?.visible, true);
  glScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      assert.equal(
        (material as THREE.MeshStandardMaterial).map ?? undefined,
        undefined,
      );
    }
  });

  stage.dispose();
  room.dispose();
  text.dispose();
  assert.equal(stageContainer.children.length, 0);
  assert.equal(roomContainer.children.length, 0);
  assert.equal(textContainer.children.length, 0);
  assert.equal(checksum(first), before);
});

test("WebGL loss recovers to CSS room and text with identical readout and no state loss", () => {
  const state = replayStudioActions(42);
  const scene = deliveredScene(state);
  const before = checksum(state);
  const {
    doc,
    stageContainer,
    roomContainer,
    textContainer,
    stage,
    room,
    text,
    webgl,
  } = mountAll();
  stage.render(scene);
  room.render(scene);
  text.render(scene);
  const stageRoot = stageContainer.children[0];
  const expected = readout(stageRoot);
  const canvas = findByTag(stageRoot, "canvas");
  assert.ok(canvas);

  canvas.dispatchEvent({ type: "webglcontextlost", preventDefault() {} });
  assert.equal(webgl.state.disposed, 1);
  const fallbackRoot = stageContainer.children[0];
  assert.equal(fallbackRoot.getAttribute("data-renderer"), "room");
  assert.deepEqual(readout(fallbackRoot), expected);
  assert.deepEqual(readout(fallbackRoot), readout(roomContainer.children[0]));
  assert.deepEqual(readout(fallbackRoot), readout(textContainer.children[0]));
  assert.equal(fallbackRoot.getAttribute("data-props"), scene.props.join(","));
  assert.equal(
    fallbackRoot.getAttribute("data-renderer"),
    "room",
    "context loss swaps stage for CSS room",
  );

  // Rendering another scene after loss still never mutates state.
  const next = applyStudio(state, { type: "advance_week" });
  const nextScene = deliveredScene(next);
  const nextBefore = checksum(next);
  stage.render(nextScene);
  room.render(nextScene);
  text.render(nextScene);
  assert.deepEqual(
    readout(stageContainer.children[0]),
    readout(roomContainer.children[0]),
  );
  assert.deepEqual(
    readout(stageContainer.children[0]),
    readout(textContainer.children[0]),
  );
  assert.equal(checksum(next), nextBefore);
  assert.equal(checksum(state), before);
  assert.equal(
    doc.createdTags.some((tag) =>
      ["img", "script", "link", "audio", "video", "iframe"].includes(tag),
    ),
    false,
  );

  stage.dispose();
  room.dispose();
  text.dispose();
  assert.ok(nextScene.props.includes("plant"));
});
