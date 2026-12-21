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
  AGENT_BEHAVIOR_TIMINGS,
  AGENT_STATION_SPOTS,
  STAGE_STATIONS,
  agentPhaseOffset,
  agentRouteBetween,
  createStageRenderer,
  projectScene,
  resolveAgentBehavior,
  type AgentStation,
  type Scene,
} from "../apps/game/src/renderers/index.ts";

const catalog = register(base, market);
const checksum = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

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
  defaultView = {
    devicePixelRatio: 1,
    requestAnimationFrame: this.raf.requestAnimationFrame,
    cancelAnimationFrame: this.raf.cancelAnimationFrame,
    matchMedia: (query: string) => ({
      matches: false,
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

function workingState(): State {
  return step(initial(42), { type: "pick", id: "base.cafe" }, catalog);
}

function waitingState(): State {
  let state = workingState();
  state = step(state, { type: "day" }, catalog);
  state = step(state, { type: "day" }, catalog);
  return state;
}

function deliveredState(): State {
  return step(
    waitingState(),
    { type: "deliver", id: "base.cafe", version: "starter-1" },
    catalog,
  );
}

function mountStage(scene: Scene, reduced = false) {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const fake = {
    renders: 0,
    scene: null as THREE.Scene | null,
    camera: null as THREE.Camera | null,
    disposed: 0,
  };
  const webgl = (_three: typeof THREE, canvas: HTMLCanvasElement) => ({
    domElement: canvas,
    shadowMap: { enabled: false },
    setPixelRatio() {},
    setSize() {},
    render(glScene: THREE.Scene, camera: THREE.Camera) {
      fake.renders += 1;
      fake.scene = glScene;
      fake.camera = camera;
    },
    dispose() {
      fake.disposed += 1;
    },
  });
  const stage = createStageRenderer({
    document: doc as unknown as Document,
    three: THREE,
    webgl,
    reducedMotion: reduced,
  });
  stage.mount(container as unknown as HTMLElement);
  stage.render(scene);
  let time = 1000;
  const stepFrames = (ms: number, stepMs = 50) => {
    let elapsed = 0;
    while (elapsed < ms) {
      time += stepMs;
      elapsed += stepMs;
      doc.raf.step(time);
    }
  };
  return { doc, container, fake, stage, stepFrames };
}

function agentGroup(scene: THREE.Scene, id = "stf_founder") {
  return scene.getObjectByName(`agent-${id}`) as THREE.Group | undefined;
}

function withAgentStation(scene: Scene, station: string): Scene {
  return Object.freeze({
    ...scene,
    agents: Object.freeze(
      scene.agents.map((agent) => Object.freeze({ ...agent, station })),
    ),
  }) as unknown as Scene;
}

function withStaff(scene: Scene, staff: Scene["staff"]): Scene {
  const visible = Object.freeze(staff.filter((person) => person.present));
  return Object.freeze({
    ...scene,
    staff,
    visibleStaff: visible,
    agents: Object.freeze(
      visible.map((person) =>
        Object.freeze({
          id: person.id,
          name: person.name,
          role: person.role,
          state: scene.agents[0]?.state ?? "relaxing",
          station: scene.agents[0]?.station ?? "breakroom",
        }),
      ),
    ),
  });
}

test("agent behavior timings map each state to deterministic cues", () => {
  const timings = AGENT_BEHAVIOR_TIMINGS;
  assert.equal(resolveAgentBehavior("working", 0, false).act, "typing");
  assert.equal(
    resolveAgentBehavior("working", timings.working.stretchStart + 0.1, false)
      .act,
    "stretch",
  );
  assert.equal(
    resolveAgentBehavior("working", 1, false).thought,
    true,
    "thought bubble pops during typing",
  );
  assert.equal(
    resolveAgentBehavior("working", timings.working.thoughtOn + 0.1, false)
      .thought,
    false,
  );

  const hold = resolveAgentBehavior("waiting", 1, false);
  assert.equal(hold.act, "hold");
  assert.equal(hold.hold, true, "waiting shows a hold cue");
  assert.equal(
    resolveAgentBehavior("waiting", timings.waiting.slumpStart + 0.1, false)
      .act,
    "slump",
  );

  assert.equal(resolveAgentBehavior("relaxing", 1, false).act, "relax");
  assert.equal(
    resolveAgentBehavior("relaxing", timings.relaxing.stretchStart + 0.1, false)
      .act,
    "stretch",
  );
  assert.equal(
    resolveAgentBehavior("relaxing", timings.relaxing.slumpStart + 0.1, false)
      .act,
    "slump",
  );
  const sleep = resolveAgentBehavior(
    "relaxing",
    timings.relaxing.sleepStart + 0.1,
    false,
  );
  assert.equal(sleep.act, "sleep");
  assert.equal(sleep.zzz, true, "sleep shows a rest cue");

  const stillWorking = resolveAgentBehavior("working", 0, true);
  assert.equal(stillWorking.act, "typing");
  assert.equal(stillWorking.thought, true);
  const stillWaiting = resolveAgentBehavior("waiting", 0, true);
  assert.equal(stillWaiting.act, "hold");
  assert.equal(stillWaiting.hold, true);
  const stillRelaxing = resolveAgentBehavior("relaxing", 0, true);
  assert.equal(stillRelaxing.act, "relax");
  assert.equal(stillRelaxing.zzz, false);

  assert.equal(
    agentPhaseOffset("stf_founder"),
    agentPhaseOffset("stf_founder"),
  );
  assert.ok(agentPhaseOffset("stf_founder") >= 0);
  assert.ok(agentPhaseOffset("stf_founder") < 2);
});

test("station spots and walking routes cover every named stage station", () => {
  assert.deepEqual(
    [...STAGE_STATIONS],
    ["desk", "hold", "testBench", "pinboard", "door", "breakroom"],
  );
  for (const station of STAGE_STATIONS) {
    const spot = AGENT_STATION_SPOTS[station];
    assert.ok(Number.isFinite(spot.x));
    assert.ok(Number.isFinite(spot.z));
    assert.ok(Number.isFinite(spot.y));
    assert.ok(spot.label.length > 0);
    for (const other of STAGE_STATIONS) {
      const route = agentRouteBetween(station, other);
      assert.ok(route.length >= 2 || station === other);
      const start = route[0];
      const end = route[route.length - 1];
      assert.equal(start.x, spot.x);
      assert.equal(start.z, spot.z);
      assert.equal(end.x, AGENT_STATION_SPOTS[other].x);
      assert.equal(end.z, AGENT_STATION_SPOTS[other].z);
    }
  }
});

test("founder dev-agent rig is procedural, pinned by staff id and read-only", () => {
  const state = workingState();
  const scene = projectScene(state, catalog);
  const before = checksum(scene);
  const { fake, stage, stepFrames } = mountStage(scene);
  const glScene = fake.scene;
  assert.ok(glScene);
  const group = agentGroup(glScene);
  assert.ok(group);
  assert.equal(group.userData.staffId, "stf_founder");
  assert.equal(group.userData.name, "Avery Chen");
  assert.equal(group.userData.founder, true);
  assert.equal(group.userData.founderDevAgent, true);
  assert.equal(group.userData.identity, "founder-dev-agent");
  assert.equal(group.userData.controllable, false);
  const badge = glScene.getObjectByName("agent-stf_founder-dev-badge");
  assert.ok(badge);
  assert.equal(badge.userData.founderDevAgent, true);
  assert.equal(badge.userData.label, "DEV");
  const headset = glScene.getObjectByName("agent-stf_founder-headset");
  assert.ok(headset);
  assert.equal(headset.userData.devAgentGear, true);

  for (const prop of ["testBench", "pinboard", "phone", "beanbag"]) {
    assert.ok(glScene.getObjectByName(prop), `stage has ${prop}`);
  }

  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      assert.equal(
        (material as THREE.MeshStandardMaterial).map ?? undefined,
        undefined,
        "agent materials are procedural without texture maps",
      );
    }
  });
  stepFrames(600);
  assert.equal(checksum(scene), before, "rendering never mutates the Scene");
  stage.dispose();
});

test("working agent types at the desk and pops thought bubbles in place", () => {
  const scene = projectScene(workingState(), catalog);
  const { fake, stage, stepFrames } = mountStage(scene);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  const spot = AGENT_STATION_SPOTS.desk;
  assert.equal(group.userData.state, "working");
  assert.equal(group.userData.station, "desk");
  assert.equal(group.userData.moving, false);
  assert.ok(Math.abs(group.position.x - spot.x) < 0.05);
  assert.ok(Math.abs(group.position.z - spot.z) < 0.05);
  const leftArm = glScene.getObjectByName("agent-stf_founder-arm-left")!;
  const thought = glScene.getObjectByName("agent-stf_founder-thought-cue")!;
  assert.ok(thought);
  assert.equal(thought.userData.cue, "thought");
  const armStart = leftArm.rotation.x;
  const seenThought = new Set<boolean>();
  let armMin = armStart;
  let armMax = armStart;
  for (let index = 0; index < 48; index += 1) {
    stepFrames(80);
    armMin = Math.min(armMin, leftArm.rotation.x);
    armMax = Math.max(armMax, leftArm.rotation.x);
    seenThought.add(thought.visible);
  }
  assert.ok(armMax - armMin > 0.1, "typing hands move while working");
  assert.ok(seenThought.has(true), "thought bubble appears");
  assert.ok(seenThought.has(false), "thought bubble pops in and out");
  assert.ok(Math.abs(group.position.x - spot.x) < 0.05);
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-hold-cue")?.visible,
    false,
  );
  stage.dispose();
});

test("waiting agent walks to the hold spot and shows a clear hold cue", () => {
  const working = projectScene(workingState(), catalog);
  const waiting = projectScene(waitingState(), catalog);
  const { fake, stage, stepFrames } = mountStage(working);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  const deskSpot = AGENT_STATION_SPOTS.desk;
  stage.render(waiting);
  const holdSpot = AGENT_STATION_SPOTS.hold;
  const carry = glScene.getObjectByName("agent-stf_founder-carry")!;
  assert.equal(group.userData.state, "waiting");
  assert.equal(group.userData.station, "hold");
  assert.equal(group.userData.moving, true);
  assert.equal(carry.visible, true, "agent carries paper while moving");
  stepFrames(700);
  assert.equal(group.userData.moving, false);
  assert.ok(Math.abs(group.position.x - holdSpot.x) < 0.05);
  assert.ok(Math.abs(group.position.z - holdSpot.z) < 0.05);
  assert.ok(
    Math.abs(group.position.x - deskSpot.x) > 0.2,
    "moved away from the desk spot",
  );
  const holdCue = glScene.getObjectByName("agent-stf_founder-hold-cue")!;
  assert.equal(holdCue.userData.cue, "hold");
  assert.equal(holdCue.visible, true);
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-thought-cue")?.visible,
    false,
  );
  assert.equal(carry.visible, false);
  assert.ok(["hold", "slump"].includes(group.userData.act));
  stage.dispose();
});

test("relaxing agent rests in the break room and cycles stretch, slump and sleep", () => {
  const scene = projectScene(deliveredState(), catalog);
  const { fake, stage, stepFrames } = mountStage(scene);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  const spot = AGENT_STATION_SPOTS.breakroom;
  assert.equal(group.userData.state, "relaxing");
  assert.equal(group.userData.station, "breakroom");
  assert.ok(Math.abs(group.position.x - spot.x) < 0.05);
  assert.ok(Math.abs(group.position.z - spot.z) < 0.05);
  const sleepCue = glScene.getObjectByName("agent-stf_founder-sleep-cue")!;
  assert.ok(sleepCue);
  assert.equal(sleepCue.userData.cue, "sleep");
  const acts = new Set<string>();
  let sawSleepCue = false;
  let sawNoSleepCue = false;
  for (let index = 0; index < 320; index += 1) {
    stepFrames(60, 60);
    acts.add(group.userData.act);
    sawSleepCue = sawSleepCue || sleepCue.visible;
    sawNoSleepCue = sawNoSleepCue || !sleepCue.visible;
  }
  for (const act of ["relax", "stretch", "slump", "sleep"]) {
    assert.ok(acts.has(act), `relaxing cycle includes ${act}`);
  }
  assert.ok(sawSleepCue, "sleep shows the zzz cue");
  assert.ok(sawNoSleepCue, "zzz cue only shows while sleeping");
  assert.equal(group.userData.hold, false);
  stage.dispose();
});

test("delivery makes the agent cheer briefly and then settle", () => {
  const waiting = projectScene(waitingState(), catalog);
  const delivered = projectScene(deliveredState(), catalog);
  const { fake, stage, stepFrames } = mountStage(waiting);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  stage.render(delivered);
  const cheerCue = glScene.getObjectByName("agent-stf_founder-cheer-cue")!;
  assert.ok(cheerCue);
  assert.equal(cheerCue.userData.cue, "cheer");
  assert.equal(cheerCue.visible, true);
  assert.equal(group.userData.act, "cheer");
  stepFrames(2200);
  assert.equal(cheerCue.visible, false);
  assert.notEqual(group.userData.act, "cheer");
  stage.dispose();
});

test("scene station changes walk the agent between every stage station", () => {
  const base = projectScene(workingState(), catalog);
  const { fake, stage, stepFrames } = mountStage(base);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  const carry = glScene.getObjectByName("agent-stf_founder-carry")!;
  for (const station of [
    "testBench",
    "pinboard",
    "door",
    "breakroom",
    "desk",
  ]) {
    const next = withAgentStation(base, station);
    stage.render(next);
    assert.equal(group.userData.station, station);
    assert.equal(group.userData.moving, true, `walks to ${station}`);
    assert.equal(carry.visible, true);
    stepFrames(2000);
    assert.equal(group.userData.moving, false, `arrives at ${station}`);
    const spot = AGENT_STATION_SPOTS[station as AgentStation];
    assert.ok(
      Math.abs(group.position.x - spot.x) < 0.05,
      `x lands at ${station}`,
    );
    assert.ok(
      Math.abs(group.position.z - spot.z) < 0.05,
      `z lands at ${station}`,
    );
    assert.equal(carry.visible, false);
  }
  stage.dispose();
});

test("reduced motion renders a static pose and cue per state with no frame loop", () => {
  const working = projectScene(workingState(), catalog);
  const waiting = projectScene(waitingState(), catalog);
  const relaxing = projectScene(deliveredState(), catalog);
  const { doc, fake, stage } = mountStage(working, true);
  const glScene = fake.scene!;
  const group = agentGroup(glScene)!;
  assert.equal(doc.raf.requested.length, 0, "no animation loop is scheduled");
  assert.equal(group.userData.station, "desk");
  assert.equal(group.userData.act, "typing");
  assert.equal(group.userData.moving, false);
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-thought-cue")?.visible,
    true,
  );

  stage.render(waiting);
  const holdSpot = AGENT_STATION_SPOTS.hold;
  assert.ok(
    Math.abs(group.position.x - holdSpot.x) < 0.05,
    "snaps to hold spot",
  );
  assert.ok(Math.abs(group.position.z - holdSpot.z) < 0.05);
  assert.equal(group.userData.moving, false);
  assert.equal(group.userData.act, "hold");
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-hold-cue")?.visible,
    true,
  );
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-thought-cue")?.visible,
    false,
  );

  stage.render(relaxing);
  const breakSpot = AGENT_STATION_SPOTS.breakroom;
  assert.ok(Math.abs(group.position.x - breakSpot.x) < 0.05);
  assert.ok(Math.abs(group.position.z - breakSpot.z) < 0.05);
  assert.equal(group.userData.act, "relax");
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-hold-cue")?.visible,
    false,
  );
  assert.equal(
    glScene.getObjectByName("agent-stf_founder-sleep-cue")?.visible,
    false,
  );
  assert.equal(doc.raf.requested.length, 0);
  stage.dispose();
});

test("founder identity stays pinned across assignments and staff stay distinct", () => {
  const staff = [
    Object.freeze({
      id: "stf_founder",
      name: "Avery Chen",
      role: "generalist",
      present: true,
    }),
    Object.freeze({
      id: "stf_designer",
      name: "Mara Vale",
      role: "designer",
      present: true,
    }),
  ];
  const working = withStaff(projectScene(workingState(), catalog), staff);
  const waiting = withStaff(projectScene(waitingState(), catalog), staff);
  const { fake, stage, stepFrames } = mountStage(working);
  const glScene = fake.scene!;
  const founder = agentGroup(glScene, "stf_founder")!;
  const designer = agentGroup(glScene, "stf_designer")!;
  assert.ok(founder);
  assert.ok(designer);
  assert.equal(founder.userData.founder, true);
  assert.equal(designer.userData.founder, false);
  assert.equal(founder.userData.identity, "founder-dev-agent");
  assert.equal(designer.userData.identity, "agent-person");
  assert.ok(glScene.getObjectByName("agent-stf_founder-dev-badge"));
  assert.equal(
    glScene.getObjectByName("agent-stf_designer-dev-badge"),
    undefined,
  );
  assert.ok(glScene.getObjectByName("agent-stf_designer-badge"));
  assert.ok(
    Math.abs(founder.position.x - designer.position.x) > 0.2,
    "agents sharing a station take separate slots",
  );
  const founderTorso = glScene.getObjectByName(
    "agent-stf_founder-torso",
  ) as THREE.Mesh;
  const designerTorso = glScene.getObjectByName(
    "agent-stf_designer-torso",
  ) as THREE.Mesh;
  const founderColor = (
    founderTorso.material as THREE.MeshStandardMaterial
  ).color.getHex();
  const designerColor = (
    designerTorso.material as THREE.MeshStandardMaterial
  ).color.getHex();
  assert.notEqual(founderColor, designerColor);

  stage.render(waiting);
  stepFrames(1000);
  assert.equal(
    agentGroup(glScene, "stf_founder"),
    founder,
    "same group object",
  );
  assert.equal(agentGroup(glScene, "stf_designer"), designer);
  assert.equal(
    (founderTorso.material as THREE.MeshStandardMaterial).color.getHex(),
    founderColor,
    "founder colour stays pinned by staff id",
  );
  assert.equal(founder.userData.founder, true);
  assert.equal(founder.userData.staffId, "stf_founder");

  const renamed = withStaff(working, [
    Object.freeze({
      id: "stf_founder",
      name: "Avery Chen",
      role: "designer",
      present: true,
    }),
  ]);
  stage.render(renamed);
  assert.equal(agentGroup(glScene, "stf_founder"), founder);
  assert.equal(
    (founderTorso.material as THREE.MeshStandardMaterial).color.getHex(),
    founderColor,
    "role changes never change identity",
  );
  assert.equal(designer.visible, false, "absent staff leave the stage");
  stage.dispose();
});

test("stage agent renderers use no external assets, clocks, randomness or controls", async () => {
  const files = [
    "../apps/game/src/renderers/stage.ts",
    "../apps/game/src/renderers/stageAgent.ts",
    "../apps/game/src/renderers/agentAnimation.ts",
  ];
  for (const file of files) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /TextureLoader|GLTFLoader|ImageLoader|new\s+Image|fetch\s*\(|https?:\/\//,
      `${file} must not load external art or hit the network`,
    );
    assert.doesNotMatch(
      source,
      /Math\.random|Date\.now|performance\.now|new\s+Date\s*\(/,
      `${file} must not use wall clock or randomness`,
    );
  }
  const stage = await readFile(
    new URL("../apps/game/src/renderers/stage.ts", import.meta.url),
    "utf8",
  );
  const listeners = [...stage.matchAll(/addEventListener\s*\(\s*"([^"]+)"/g)];
  assert.deepEqual(
    listeners.map((match) => match[1]),
    ["webglcontextlost"],
    "only WebGL context loss is listened to",
  );
  assert.doesNotMatch(
    stage,
    /keydown|pointerdown|mousedown|touchstart|onclick/,
  );
  for (const file of files.slice(1)) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /addEventListener|onclick|keydown|pointerdown/);
  }
});
