import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import {
  initial,
  register,
  step,
  type State,
} from "../packages/core/src/game.ts";
import {
  ROOM_CSS,
  THEME_IDS,
  ambientForDay,
  applyTheme,
  createRoomRenderer,
  createTextRenderer,
  cssVariables,
  cssVarsText,
  formatCash,
  formatStaffLine,
  projectScene,
  readoutParts,
  themes,
  type Scene,
} from "../apps/game/src/renderers/index.ts";

const catalog = register(base, market);

class FakeElement {
  tagName: string;
  className = "";
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  style: Record<string, unknown>;
  private text = "";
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
}

class FakeDocument {
  head = new FakeElement("head");
  createElement(tagName: string) {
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

function byClass(root: FakeElement, className: string): FakeElement[] {
  const out: FakeElement[] = [];
  if (root.className === className) out.push(root);
  for (const child of root.children) out.push(...byClass(child, className));
  return out;
}

function readout(root: FakeElement) {
  const text = (key: string) => byAttr(root, "data-scene", key)?.textContent;
  return { day: text("day"), cash: text("cash"), staff: text("staff") };
}

function themeHost() {
  const vars: Record<string, string> = {};
  const target = {
    style: {
      setProperty(name: string, value: string) {
        vars[name] = value;
      },
    },
  };
  return { vars, target };
}

const checksum = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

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

test("scene projection is a frozen read-only view of game state", () => {
  const start = initial(42);
  const first = projectScene(start, catalog);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.staff), true);
  assert.equal(Object.isFrozen(first.staff[0]), true);
  assert.equal(Object.isFrozen(first.visibleStaff), true);
  assert.equal(Object.isFrozen(first.anchors), true);
  assert.equal(first.room, "Bedroom");
  assert.equal(first.propertyTier, "bedroom");
  assert.equal(first.cashCents, 250000);
  assert.equal(first.day, 1);
  assert.equal(first.ambient, "morning");
  assert.equal(first.activity, "choosing");
  assert.equal(first.activityLabel, "Choosing a first commission");
  assert.deepEqual(
    first.visibleStaff.map((person) => person.name),
    ["Avery Chen"],
  );
  assert.deepEqual(
    [...first.anchors],
    ["window", "plant", "desk", "monitor", "seat"],
  );
  assert.equal(first.activeProjectId, null);
  assert.equal(first.completedCount, 0);
  assert.throws(() => {
    (first as { day: number }).day = 99;
  }, TypeError);

  let state = step(start, { type: "pick", id: "base.cafe" }, catalog);
  let scene = projectScene(state, catalog);
  assert.equal(scene.activity, "working");
  assert.equal(scene.activityLabel, "Working on Early Bird");
  assert.equal(scene.activeProjectId, "base.cafe");
  assert.equal(scene.activeDaysLeft, 2);

  state = step(state, { type: "day" }, catalog);
  scene = projectScene(state, catalog);
  assert.equal(scene.day, 2);
  assert.equal(scene.ambient, "afternoon");
  assert.equal(scene.activeDaysLeft, 1);

  state = step(state, { type: "day" }, catalog);
  scene = projectScene(state, catalog);
  assert.equal(scene.day, 3);
  assert.equal(scene.ambient, "evening");
  assert.equal(scene.activity, "ready");
  assert.equal(scene.activityLabel, "Ready to deliver Early Bird");

  state = step(
    state,
    { type: "deliver", id: "base.cafe", version: "starter-1" },
    catalog,
  );
  scene = projectScene(state, catalog);
  assert.equal(scene.cashCents, 335000);
  assert.equal(scene.activity, "between");
  assert.equal(scene.activityLabel, "Between commissions");
  assert.equal(scene.completedCount, 1);
  assert.equal(scene.activeProjectId, null);

  assert.equal(ambientForDay(4), "night");
  assert.equal(ambientForDay(5), "morning");
  assert.throws(() => ambientForDay(0), /positive safe integer/);

  const input = [
    {
      id: "stf_founder",
      name: "Avery Chen",
      role: "generalist",
      present: false,
    },
    { id: "stf_designer", name: "Mara Vale", role: "designer", present: true },
  ];
  const custom = projectScene(initial(4), catalog, input);
  assert.deepEqual(
    custom.visibleStaff.map((person) => person.name),
    ["Mara Vale"],
  );
  input[1].name = "Mutated Later";
  assert.equal(custom.visibleStaff[0].name, "Mara Vale");
  assert.equal(formatStaffLine(custom), "1 on floor · Mara Vale");
  const alone = projectScene(initial(1), catalog, [
    {
      id: "stf_founder",
      name: "Avery Chen",
      role: "generalist",
      present: false,
    },
  ]);
  assert.equal(formatStaffLine(alone), "Nobody on the floor");
  assert.equal(formatCash(123450), "$1,234.50");
  assert.equal(formatCash(645000), "$6,450");
  assert.equal(formatCash(0), "$0");
  assert.equal(formatCash(-2500), "-$25");
  assert.throws(() => formatCash(1.5), /whole number of cents/);
  assert.deepEqual(readoutParts(scene), {
    dayLine: "Day 3 · Bedroom",
    cash: "$3,350",
    staffLine: "1 on floor · Avery Chen",
    activity: "Between commissions",
    ambient: "evening",
    allocation: "No active allocation",
  });
});

test("themes are independent frozen design tokens and CSS variables", () => {
  assert.deepEqual([...THEME_IDS], ["mint", "night"]);
  const mint = themes.mint;
  const night = themes.night;
  assert.equal(Object.isFrozen(themes), true);
  assert.equal(Object.isFrozen(mint), true);
  assert.equal(Object.isFrozen(mint.color), true);
  assert.equal(Object.isFrozen(night.font), true);
  assert.deepEqual(
    Object.keys(mint.color).sort(),
    Object.keys(night.color).sort(),
  );
  assert.deepEqual(mint.font, night.font);
  assert.deepEqual(mint.space, night.space);
  assert.deepEqual(mint.radius, night.radius);
  for (const key of ["bg", "fg", "sky", "sun", "floor", "panel"] as const)
    assert.notEqual(
      mint.color[key],
      night.color[key],
      `${key} differs between palettes`,
    );

  const mintVars = cssVariables("mint");
  const nightVars = cssVariables("night");
  assert.equal(Object.isFrozen(mintVars), true);
  assert.equal(mintVars["--bg"], "#f7f6ef");
  assert.equal(nightVars["--bg"], "#162234");
  assert.notEqual(mintVars["--sky"], nightVars["--sky"]);
  assert.equal(mintVars["--font-body"], nightVars["--font-body"]);
  assert.equal(mintVars["--space-page-x"], "20px");
  assert.equal(mintVars["--radius-scene"], "18px");
  assert.match(cssVarsText("mint"), /--bg:#f7f6ef/);
  assert.match(cssVarsText("night"), /--panel:#203047/);
  assert.throws(() => cssVariables("neon" as never), /Unknown theme "neon"/);
  const host = themeHost();
  assert.equal(applyTheme(host.target, "night"), host.target);
  assert.equal(host.vars["--bg"], "#162234");
});

test("two palettes and a text fallback show the same cash, day and staff", () => {
  const state = playedState();
  const scene = projectScene(state, catalog);
  const doc = new FakeDocument();
  const fontDocument = doc as unknown as Document;
  const mintHost = themeHost();
  const nightHost = themeHost();
  applyTheme(mintHost.target, "mint");
  applyTheme(nightHost.target, "night");
  assert.notEqual(mintHost.vars["--bg"], nightHost.vars["--bg"]);
  assert.notEqual(mintHost.vars["--sky"], nightHost.vars["--sky"]);
  assert.equal(mintHost.vars["--font-body"], nightHost.vars["--font-body"]);

  const mintContainer = doc.createElement("div");
  const nightContainer = doc.createElement("div");
  const textContainer = doc.createElement("div");
  const mintRoom = createRoomRenderer({ document: fontDocument });
  const nightRoom = createRoomRenderer({ document: fontDocument });
  const text = createTextRenderer({ document: fontDocument });
  assert.equal(mintRoom.kind, "room");
  assert.equal(nightRoom.kind, "room");
  assert.equal(text.kind, "text");
  mintRoom.mount(mintContainer as unknown as HTMLElement);
  nightRoom.mount(nightContainer as unknown as HTMLElement);
  text.mount(textContainer as unknown as HTMLElement);
  const stateCheck = checksum(state);
  mintRoom.render(scene);
  nightRoom.render(scene);
  text.render(scene);
  assert.equal(checksum(state), stateCheck, "rendering never mutates state");

  const expected = {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  };
  const readings = [
    readout(mintContainer.children[0]),
    readout(nightContainer.children[0]),
    readout(textContainer.children[0]),
  ];
  for (const reading of readings) assert.deepEqual(reading, expected);
  assert.equal(new Set(readings.map((r) => JSON.stringify(r))).size, 1);

  const textRoot = textContainer.children[0];
  assert.equal(textRoot.getAttribute("data-renderer"), "text");
  assert.equal(
    byAttr(textRoot, "data-scene", "activity")?.textContent,
    "Between commissions",
  );
  assert.equal(
    byAttr(textRoot, "data-scene", "ambient")?.textContent,
    "evening",
  );
  const roomRoot = mintContainer.children[0];
  assert.equal(roomRoot.getAttribute("data-day"), "3");
  assert.equal(roomRoot.getAttribute("data-activity"), "between");
  assert.equal(roomRoot.getAttribute("data-ambient"), "evening");
  assert.equal(roomRoot.getAttribute("data-staff-present"), "1");
  assert.equal(byClass(roomRoot, "hd-person").length, 1);

  mintRoom.dispose();
  nightRoom.dispose();
  text.dispose();
  assert.equal(mintContainer.children.length, 0);
  assert.equal(nightContainer.children.length, 0);
  assert.equal(textContainer.children.length, 0);
});

test("renderer lifecycle mounts, renders and disposes cleanly", () => {
  const doc = new FakeDocument();
  const fontDocument = doc as unknown as Document;
  const container = doc.createElement("div") as unknown as HTMLElement;
  const fakeContainer = container as unknown as FakeElement;
  const room = createRoomRenderer({ document: fontDocument });
  const scene = projectScene(playedState(), catalog);
  assert.throws(() => room.render(scene), /mount\(\) first/);
  room.mount(container);
  assert.equal(fakeContainer.children.length, 1);
  const root = fakeContainer.children[0];
  assert.equal(root.getAttribute("data-renderer"), "room");
  assert.equal(doc.head.children.length, 1);
  const styleEl = doc.head.children[0];
  assert.equal(styleEl.tagName, "style");
  assert.equal(styleEl.getAttribute("data-renderer-style"), "room");
  assert.equal(styleEl.textContent, ROOM_CSS);
  assert.ok(ROOM_CSS.includes('[data-renderer="room"]'));
  assert.throws(() => room.mount(container), /already mounted/);

  room.render(scene);
  assert.deepEqual(readout(root), {
    day: "Day 3 · Bedroom",
    cash: "$3,350",
    staff: "1 on floor · Avery Chen",
  });

  const busy = projectScene(
    step(playedState(), { type: "pick", id: "base.tasks" }, catalog),
    catalog,
    [
      { id: "stf_founder", name: "Avery Chen", role: "generalist" },
      { id: "stf_designer", name: "Mara Vale", role: "designer" },
    ],
  );
  room.render(busy);
  assert.equal(byClass(root, "hd-person").length, 2);
  assert.equal(readout(root).staff, "2 on floor · Avery Chen, Mara Vale");
  const single = projectScene(
    step(playedState(), { type: "pick", id: "base.tasks" }, catalog),
    catalog,
    [
      { id: "stf_founder", name: "Avery Chen", role: "generalist" },
      {
        id: "stf_designer",
        name: "Mara Vale",
        role: "designer",
        present: false,
      },
    ],
  );
  room.render(single);
  assert.equal(byClass(root, "hd-person").length, 1);

  room.dispose();
  assert.equal(fakeContainer.children.length, 0);
  assert.equal(doc.head.children.length, 0);
  assert.throws(() => room.render(scene), /mount\(\) first/);
  room.mount(container);
  room.render(scene);
  assert.equal(fakeContainer.children.length, 1);
  room.dispose();
  assert.equal(fakeContainer.children.length, 0);

  const text = createTextRenderer({ document: fontDocument });
  assert.throws(() => text.render(scene), /mount\(\) first/);
  text.mount(container);
  assert.equal(fakeContainer.children.length, 1);
  assert.equal(fakeContainer.children[0].getAttribute("data-renderer"), "text");
  text.render(scene);
  assert.equal(
    byAttr(fakeContainer.children[0], "data-scene", "cash")?.textContent,
    "$3,350",
  );
  assert.throws(() => text.mount(container), /already mounted/);
  text.dispose();
  assert.equal(fakeContainer.children.length, 0);
  assert.equal(doc.head.children.length, 0);
});

test("theme swaps leave game and save checksums unchanged", async () => {
  const state = playedState();
  const stateBefore = checksum(state);
  const saveRaw = JSON.parse(
    await readFile(
      new URL("./fixtures/contracts/save.json", import.meta.url),
      "utf8",
    ),
  );
  const saveBefore = checksum(saveRaw);
  assert.equal(state.day, 3);
  assert.equal(state.cents, 335000);

  const host = themeHost();
  applyTheme(host.target, "night");
  const nightVars = { ...host.vars };
  applyTheme(host.target, "mint");
  const mintVars = { ...host.vars };
  assert.notDeepEqual(nightVars, mintVars);
  assert.equal(checksum(state), stateBefore);
  assert.equal(checksum(saveRaw), saveBefore);
  assert.equal(saveRaw.clock.day, 3);

  applyTheme(host.target, "night");
  assert.deepEqual(host.vars, nightVars);
  applyTheme(host.target, "mint");
  assert.deepEqual(host.vars, mintVars);
  assert.equal(checksum(state), stateBefore);
  assert.equal(checksum(saveRaw), saveBefore);

  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const room = createRoomRenderer({ document: doc as unknown as Document });
  room.mount(container as unknown as HTMLElement);
  room.render(projectScene(state, catalog));
  assert.equal(checksum(state), stateBefore);
  room.dispose();
});

test("CSS room renderer shows the plant only when the scene props own it", () => {
  const doc = new FakeDocument();
  const state = playedState();
  const withoutPlant = [
    "window",
    "door",
    "desk",
    "monitor",
    "chair",
    "bed",
    "rug",
    "lamp",
    "cashJar",
  ] as const;
  const container = doc.createElement("div");
  const room = createRoomRenderer({ document: doc as unknown as Document });
  room.mount(container as unknown as HTMLElement);
  const root = container.children[0];
  const plant = byClass(root, "hd-plant")[0];
  assert.ok(plant);

  room.render(projectScene(state, catalog, undefined, null, withoutPlant));
  assert.equal(plant.style.display, "none");
  assert.equal(root.getAttribute("data-props"), withoutPlant.join(","));

  room.render(projectScene(state, catalog));
  assert.equal(plant.style.display, "");
  assert.equal(
    root.getAttribute("data-props"),
    "window,door,desk,monitor,chair,bed,rug,lamp,plant,cashJar",
  );
  room.dispose();
});
