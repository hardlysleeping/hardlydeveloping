import type * as Three from "three";
import type { Renderer } from "./contracts.ts";
import { createRoomRenderer } from "./domRoom.ts";
import { readoutParts } from "./readout.ts";
import type { AmbientTime, Scene } from "./scene.ts";
import { createAgentStage, type AgentStage } from "./stageAgent.ts";
import { createTextRenderer } from "./textFallback.ts";

type ThreeModule = typeof import("three");

export type WebGLLike = {
  domElement: HTMLCanvasElement;
  shadowMap?: { enabled: boolean };
  setPixelRatio?: (ratio: number) => void;
  setSize: (width: number, height: number, updateStyle?: boolean) => void;
  render: (scene: Three.Scene, camera: Three.Camera) => void;
  dispose: () => void;
};

export type StageOptions = {
  document?: Document;
  /** Injected Three.js module, or null to exercise the missing-library path. */
  three?: ThreeModule | null;
  /** Override the lazy loader; defaults to import("three"). */
  loadThree?: () => Promise<ThreeModule>;
  /** Override WebGL context creation; defaults to WebGLRenderer. */
  webgl?: (three: ThreeModule, canvas: HTMLCanvasElement) => WebGLLike;
  /** First fallback choice; the text fallback is tried if it fails. */
  fallback?: () => Renderer;
  /** Normalized position of the desk screen for the host's accessible control. */
  transparent?: boolean;
  onMonitorPosition?: (x: number, y: number) => void;
  reducedMotion?: boolean;
};

export type StageRenderer = Renderer & { readonly ready: Promise<void> };

type Mood = Readonly<{
  background: number;
  sky: number;
  key: number;
  keyIntensity: number;
  hemisphereSky: number;
  hemisphereGround: number;
  hemisphereIntensity: number;
}>;

const MOODS: Readonly<Record<AmbientTime, Mood>> = Object.freeze({
  morning: Object.freeze({
    background: 0xf7e4c2,
    sky: 0x9ed5e8,
    key: 0xfff2d6,
    keyIntensity: 1.5,
    hemisphereSky: 0xfff3df,
    hemisphereGround: 0x6b4a3a,
    hemisphereIntensity: 0.75,
  }),
  afternoon: Object.freeze({
    background: 0xffe6b0,
    sky: 0x86c9ee,
    key: 0xffe4ae,
    keyIntensity: 1.75,
    hemisphereSky: 0xfff0cc,
    hemisphereGround: 0x6b4a3a,
    hemisphereIntensity: 0.85,
  }),
  evening: Object.freeze({
    background: 0xf2b287,
    sky: 0xf0a874,
    key: 0xffb27a,
    keyIntensity: 1.3,
    hemisphereSky: 0xffcfa8,
    hemisphereGround: 0x5a3b3a,
    hemisphereIntensity: 0.6,
  }),
  night: Object.freeze({
    background: 0x1c2a45,
    sky: 0x334a72,
    key: 0x9db4e0,
    keyIntensity: 0.7,
    hemisphereSky: 0x9fb4d8,
    hemisphereGround: 0x252036,
    hemisphereIntensity: 0.4,
  }),
});

export const STAGE_CSS = `
[data-renderer="stage"] {
  position: relative;
  overflow: hidden;
  height: 300px;
  border-radius: var(--radius-scene, 18px);
  background: #f7e4c2;
  isolation: isolate;
}
[data-renderer="stage"] canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.hd-stage-readout {
  position: absolute;
  top: 16px;
  left: 16px;
  max-width: calc(100% - 32px);
  padding: 10px 16px;
  border-radius: var(--radius-panel, 12px);
  border: 1px solid var(--line, transparent);
  background: var(--panel, #faf7e6);
  color: var(--panel-fg, #173434);
  font: var(--font-body, 16px/1.45 system-ui);
  pointer-events: none;
}
.hd-stage-readout span,
.hd-stage-readout strong,
.hd-stage-readout em {
  display: block;
}
.hd-stage-readout strong {
  font-size: 27px;
  line-height: 1.2;
}
.hd-stage-readout em {
  font-style: normal;
  font-size: 12px;
  opacity: 0.86;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hd-stage-readout [data-scene="activity"],
.hd-stage-readout [data-scene="ambient"] {
  font-size: 11px;
  opacity: 0.75;
  text-transform: capitalize;
}
.hd-stage-readout [data-scene="allocation"] {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.3;
  opacity: 0.78;
}
[data-renderer="stage"][data-reduced-motion="true"] canvas {
  animation: none !important;
}
@media (max-width: 600px) {
  [data-renderer="stage"] {
    height: 245px;
  }
  .hd-stage-readout {
    top: 9px;
    left: 10px;
    max-width: calc(100% - 20px);
    padding: 8px;
    font-size: 12px;
  }
  .hd-stage-readout strong {
    font-size: 20px;
  }
  .hd-stage-readout em {
    font-size: 10.5px;
  }
  .hd-stage-readout [data-scene="activity"],
  .hd-stage-readout [data-scene="ambient"] {
    font-size: 10px;
  }
  .hd-stage-readout [data-scene="allocation"] {
    font-size: 10px;
  }
}
`;

type RoomRig = {
  scene: Three.Scene;
  camera: Three.OrthographicCamera;
  hemisphere: Three.HemisphereLight;
  keyLight: Three.DirectionalLight;
  clouds: Three.Object3D[];
  agents: AgentStage;
};

type MaterialOptions = {
  roughness?: number;
  metalness?: number;
  transparent?: boolean;
  opacity?: number;
};

function buildRoom(three: ThreeModule): RoomRig {
  const scene = new three.Scene();
  scene.name = "room";
  scene.background = new three.Color(MOODS.morning.background);

  const materials = new Map<string, Three.MeshStandardMaterial>();
  const material = (color: number, opts: MaterialOptions = {}) => {
    const key = [
      color,
      opts.roughness ?? 0.85,
      opts.metalness ?? 0.02,
      opts.transparent ? "t" : "o",
      opts.opacity ?? 1,
    ].join(":");
    let found = materials.get(key);
    if (!found) {
      found = new three.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.85,
        metalness: opts.metalness ?? 0.02,
        flatShading: true,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
      });
      materials.set(key, found);
    }
    return found;
  };

  const group = (name: string, x = 0, y = 0, z = 0) => {
    const node = new three.Group();
    node.name = name;
    node.position.set(x, y, z);
    scene.add(node);
    return node;
  };

  const box = (
    name: string,
    width: number,
    height: number,
    depth: number,
    color: number,
    x: number,
    y: number,
    z: number,
    parent: Three.Object3D = scene,
    opts?: MaterialOptions,
  ) => {
    const node = new three.Mesh(
      new three.BoxGeometry(width, height, depth),
      material(color, opts),
    );
    node.name = name;
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  };

  const sphere = (
    name: string,
    radius: number,
    color: number,
    x: number,
    y: number,
    z: number,
    parent: Three.Object3D = scene,
  ) => {
    const node = new three.Mesh(
      new three.SphereGeometry(radius, 12, 9),
      material(color),
    );
    node.name = name;
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  };

  const cylinder = (
    name: string,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    color: number,
    x: number,
    y: number,
    z: number,
    parent: Three.Object3D = scene,
    opts?: MaterialOptions,
  ) => {
    const node = new three.Mesh(
      new three.CylinderGeometry(radiusTop, radiusBottom, height, 14),
      material(color, opts),
    );
    node.name = name;
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  };

  const camera = new three.OrthographicCamera(-4.6, 4.6, 2.9, -2.9, 0.1, 60);
  camera.name = "camera";
  camera.position.set(5.8, 4.8, 6.9);
  camera.lookAt(0, 1.1, 0);

  const hemisphere = new three.HemisphereLight(0xfff3df, 0x6b4a3a, 0.75);
  hemisphere.name = "hemi-light";
  scene.add(hemisphere);
  const keyLight = new three.DirectionalLight(0xfff2d6, 1.5);
  keyLight.name = "key-light";
  keyLight.position.set(4, 7, 5);
  scene.add(keyLight);
  const fillLight = new three.DirectionalLight(0xfff5ed, 0.85);
  fillLight.name = "fill-light";
  fillLight.position.set(-4, 3, -3);
  scene.add(fillLight);

  // Room shell and floor dressing.
  box("floor", 4.6, 0.16, 4.2, 0xcd8655, 0, -0.08, 0);
  box("rug", 2.1, 0.04, 1.45, 0xb55f50, 0.3, 0.02, 0.85);
  box("wall-back", 4.6, 2.6, 0.16, 0xffe0b0, 0, 1.3, -2.03);
  box("wall-side", 0.16, 2.6, 4.2, 0xb2d4cc, -2.23, 1.3, 0);
  box("baseboard-back", 4.6, 0.16, 0.06, 0xd9be97, 0, 0.08, -1.92);
  box("baseboard-side", 0.06, 0.16, 4.2, 0xd9be97, -2.12, 0.08, 0);

  // A framed gold check for each of the first four shipped commissions.
  for (let i = 0; i < 4; i++) {
    const frame = group(`shipped-${i}`, -2.11, 1.74, 1.48 - i * 0.83);
    frame.visible = false;
    box("award-frame", 0.07, 0.78, 0.66, 0x653f2b, 0, 0, 0, frame);
    box("award-mat", 0.04, 0.67, 0.55, 0xffebb9, 0.05, 0, 0, frame);
    box("award-face", 0.03, 0.55, 0.44, 0x176c60, 0.08, 0, 0, frame);
    box(
      "check-short",
      0.05,
      0.18,
      0.068,
      0xffcf45,
      0.11,
      -0.065,
      0.097,
      frame,
    ).rotation.x = 0.76;
    box(
      "check-long",
      0.05,
      0.34,
      0.068,
      0xffcf45,
      0.11,
      0.01,
      -0.055,
      frame,
    ).rotation.x = -0.56;
  }

  // Window with sky, sun and drifting clouds.
  const windowGroup = group("window", 1.05, 1.55, -1.94);
  box("sky", 1.12, 0.88, 0.04, 0x9ed5e8, 0, 0, 0.02, windowGroup, {
    roughness: 0.6,
  });
  const frame = 0xfff4dc;
  box("window-top", 1.32, 0.09, 0.1, frame, 0, 0.49, 0.06, windowGroup);
  box("window-bottom", 1.32, 0.09, 0.1, frame, 0, -0.49, 0.06, windowGroup);
  box("window-left", 0.09, 1.07, 0.1, frame, -0.62, 0, 0.06, windowGroup);
  box("window-right", 0.09, 1.07, 0.1, frame, 0.62, 0, 0.06, windowGroup);
  box("window-mullion-v", 0.04, 0.88, 0.07, frame, 0, 0, 0.075, windowGroup);
  box("window-mullion-h", 1.12, 0.04, 0.07, frame, 0, 0.02, 0.075, windowGroup);
  box("window-sill", 1.44, 0.09, 0.18, frame, 0, -0.57, 0.12, windowGroup);
  sphere("sun", 0.11, 0xffd27a, -0.34, 0.24, 0.065, windowGroup);

  const clouds: Three.Object3D[] = [];
  const cloudStarts = [-0.32, 0.03, 0.31];
  for (let index = 0; index < 3; index += 1) {
    const cloud = new three.Group();
    cloud.name = `cloud-${index}`;
    cloud.position.set(cloudStarts[index], 0.16 - index * 0.17, 0.09);
    windowGroup.add(cloud);
    box(`cloud-${index}-a`, 0.24, 0.08, 0.03, 0xfffdf7, 0, 0, 0, cloud, {
      roughness: 1,
    });
    box(`cloud-${index}-b`, 0.14, 0.07, 0.03, 0xfffdf7, 0.09, 0.055, 0, cloud, {
      roughness: 1,
    });
    clouds.push(cloud);
  }

  // Door.
  const door = group("door", -1.55, 0, -1.93);
  box("door-slab", 0.9, 1.9, 0.1, 0x8a5a42, 0, 0.95, 0.05, door);
  box("door-panel", 0.68, 0.72, 0.04, 0x9c6c50, 0, 1.3, 0.11, door);
  box("door-panel-low", 0.68, 0.55, 0.04, 0x9c6c50, 0, 0.48, 0.11, door);
  sphere("door-knob", 0.065, 0xe2b55c, 0.33, 0.95, 0.13, door);

  // Desk with keyboard, mouse, monitor and cash jar.
  const desk = group("desk", 1.1, 0, -0.45);
  box("desk-top", 1.46, 0.1, 0.72, 0xa36a47, 0, 0.8, 0, desk);
  for (const [sx, sz] of [
    [-0.62, -0.27],
    [0.62, -0.27],
    [-0.62, 0.27],
    [0.62, 0.27],
  ]) {
    box(`desk-leg-${sx}-${sz}`, 0.09, 0.78, 0.09, 0x7d5138, sx, 0.39, sz, desk);
  }
  box("keyboard", 0.58, 0.035, 0.2, 0xeadcc6, 0, 0.867, 0.16, desk);
  box("mouse", 0.1, 0.04, 0.14, 0xeadcc6, 0.4, 0.87, 0.17, desk);

  const monitor = group("monitor", 1.1, 1.32, -0.58);
  box("monitor-shell", 0.68, 0.47, 0.07, 0x27343b, 0, 0, 0, monitor);
  box("monitor-screen", 0.56, 0.35, 0.03, 0x83e6c2, 0, 0, 0.045, monitor, {
    roughness: 0.35,
    metalness: 0.05,
  });
  box("monitor-neck", 0.08, 0.2, 0.06, 0x27343b, 0, -0.335, 0, monitor);
  box("monitor-base", 0.3, 0.05, 0.22, 0x27343b, 0, -0.445, 0.03, monitor);

  const chair = group("chair", 1.1, 0, 0.5);
  box("chair-seat", 0.54, 0.12, 0.54, 0x3d607c, 0, 0.54, 0, chair);
  box("chair-back", 0.54, 0.64, 0.11, 0x34566f, 0, 0.86, 0.27, chair);
  for (const [sx, sz] of [
    [-0.2, -0.2],
    [0.2, -0.2],
    [-0.2, 0.2],
    [0.2, 0.2],
  ]) {
    box(
      `chair-leg-${sx}-${sz}`,
      0.07,
      0.5,
      0.07,
      0x2c3f50,
      sx,
      0.25,
      sz,
      chair,
    );
  }

  const bed = group("bed", -1.35, 0, 0.8);
  box("bed-base", 1.2, 0.32, 1.95, 0x80553d, 0, 0.22, 0, bed);
  box("bed-mattress", 1.1, 0.17, 1.78, 0xf5ebd9, 0, 0.47, 0, bed);
  box("bed-blanket", 1.12, 0.09, 1.05, 0xcc7a60, 0, 0.56, 0.38, bed);
  box("bed-pillow", 0.68, 0.13, 0.36, 0xfdf8ee, 0, 0.6, -0.66, bed);

  const plant = group("plant", -0.42, 0, -1.5);
  cylinder("plant-pot", 0.2, 0.26, 0.34, 0xc86f50, 0, 0.17, 0, plant);
  cylinder("plant-stem", 0.045, 0.06, 0.5, 0x4b7a47, 0, 0.56, 0, plant);
  sphere("plant-leaf-0", 0.2, 0x4f9360, 0, 0.86, 0, plant);
  sphere("plant-leaf-1", 0.15, 0x5aa36a, -0.18, 0.72, 0.05, plant);
  sphere("plant-leaf-2", 0.15, 0x458557, 0.17, 0.7, 0.08, plant);

  const lamp = group("lamp", 1.95, 0, 1.25);
  cylinder("lamp-base", 0.27, 0.3, 0.08, 0x7c5845, 0, 0.04, 0, lamp);
  cylinder("lamp-pole", 0.035, 0.04, 1.6, 0x7c5845, 0, 0.84, 0, lamp);
  cylinder("lamp-shade", 0.17, 0.34, 0.4, 0xf6cd83, 0, 1.72, 0, lamp, {
    roughness: 0.6,
  });
  const lampLight = new three.PointLight(0xffd9a0, 0.5, 3.2);
  lampLight.name = "lamp-light";
  lampLight.position.set(0, 1.58, 0);
  lamp.add(lampLight);

  const cashJar = group("cashJar", 1.64, 0.99, -0.38);
  cylinder("cash-jar-glass", 0.14, 0.15, 0.28, 0xcdebe4, 0, 0, 0, cashJar, {
    roughness: 0.25,
    transparent: true,
    opacity: 0.78,
  });
  cylinder("cash-jar-rim", 0.155, 0.155, 0.04, 0xb6dcd5, 0, 0.14, 0, cashJar);
  for (const [index, cx] of [
    [0, -0.04],
    [1, 0.03],
    [2, 0],
  ] as const) {
    cylinder(
      `coin-${index}`,
      0.055,
      0.055,
      0.025,
      0xffcf5a,
      cx,
      -0.08 + index * 0.012,
      0.02,
      cashJar,
      { metalness: 0.55, roughness: 0.3 },
    );
  }

  // Station dressing for the agent's other stops (desk, door and window
  // already exist): test bench, pinboard + wall phone, and break corner.
  const testBench = group("testBench", -0.9, 0, -0.85);
  box("test-bench-top", 0.84, 0.09, 0.48, 0x8a6a4d, 0, 0.72, 0, testBench);
  for (const [sx, sz] of [
    [-0.34, -0.18],
    [0.34, -0.18],
    [-0.34, 0.18],
    [0.34, 0.18],
  ]) {
    box(
      `test-bench-leg-${sx}-${sz}`,
      0.08,
      0.7,
      0.08,
      0x6f523c,
      sx,
      0.35,
      sz,
      testBench,
    );
  }
  box("test-bench-kit", 0.38, 0.16, 0.26, 0x27343b, -0.14, 0.85, 0, testBench);
  box(
    "test-bench-lamp",
    0.09,
    0.09,
    0.09,
    0x83e6c2,
    0.22,
    0.82,
    -0.1,
    testBench,
  );
  box(
    "test-bench-stamp",
    0.16,
    0.12,
    0.16,
    0xd9a05b,
    0.22,
    0.83,
    0.1,
    testBench,
  );

  const pinboard = group("pinboard", -0.15, 1.45, -1.95);
  box("pinboard-board", 0.86, 0.6, 0.07, 0xc98a55, 0, 0, 0, pinboard);
  box("pinboard-frame-top", 0.94, 0.06, 0.09, 0x7c5845, 0, 0.32, 0, pinboard);
  box(
    "pinboard-frame-bottom",
    0.94,
    0.06,
    0.09,
    0x7c5845,
    0,
    -0.32,
    0,
    pinboard,
  );
  const noteColors = [0xfff1a8, 0xf7b2a4, 0xb9e4d0, 0xbfd6f6];
  for (let index = 0; index < 4; index += 1) {
    box(
      `pinboard-note-${index}`,
      0.16,
      0.16,
      0.02,
      noteColors[index],
      -0.26 + (index % 2) * 0.26,
      0.1 - Math.floor(index / 2) * 0.22,
      0.05,
      pinboard,
    );
    sphere(
      `pinboard-pin-${index}`,
      0.03,
      0xe2574c,
      -0.26 + (index % 2) * 0.26,
      0.16 - Math.floor(index / 2) * 0.22,
      0.07,
      pinboard,
    );
  }

  const phone = group("phone", 0.22, 1.12, -1.9);
  box("phone-body", 0.24, 0.34, 0.12, 0x27343b, 0, 0, 0, phone);
  box("phone-screen", 0.16, 0.16, 0.03, 0xcdebe4, 0, 0.04, 0.075, phone);
  box("phone-handset", 0.28, 0.08, 0.1, 0x3d5566, 0, -0.16, 0.06, phone);
  box("phone-cord", 0.03, 0.22, 0.03, 0x3d5566, 0.14, -0.24, 0.07, phone);

  const beanbag = group("beanbag", -0.5, 0, 1.32);
  const bag = new three.Mesh(
    new three.SphereGeometry(0.38, 14, 10),
    material(0x6b8f71),
  );
  bag.name = "beanbag-seat";
  bag.position.set(0, 0.24, 0);
  bag.scale.set(1, 0.55, 0.95);
  beanbag.add(bag);
  const bagBack = new three.Mesh(
    new three.SphereGeometry(0.26, 12, 9),
    material(0x5b7f63),
  );
  bagBack.name = "beanbag-back";
  bagBack.position.set(0, 0.42, 0.26);
  bagBack.scale.set(1, 0.7, 0.6);
  beanbag.add(bagBack);
  cylinder("rest-mug", 0.07, 0.08, 0.16, 0xf5ebd9, 0.42, 0.08, -0.1, beanbag);
  box("rest-side-table", 0.34, 0.06, 0.34, 0xa36a47, 0.42, 0.02, -0.1, beanbag);

  // Timber plinth, painted trim, warm lamps and the studio bookshelf.
  box("plinth", 4.66, 0.17, 4.26, 0x473348, 0, -0.235, 0);
  box("edge-back", 4.72, 0.11, 0.23, 0x69435b, 0, 2.62, -2.03);
  box("edge-left", 0.23, 0.11, 4.26, 0x69435b, -2.23, 2.62, 0);
  box("post-left", 0.23, 2.65, 0.12, 0x825063, -2.23, 1.3, 2.08);
  box("post-right", 0.13, 2.64, 0.22, 0x825063, 2.27, 1.3, -2.03);
  for (let i = 0; i < 12; i++) {
    box(
      "floor-joint-" + i,
      4.5,
      0.005,
      0.012,
      0x76483d,
      0,
      0.002,
      -1.83 + i * 0.342,
    );
    box(
      "board-end-" + i,
      0.012,
      0.005,
      0.34,
      0x76483d,
      ((i % 4) - 1.5) * 0.9,
      0.002,
      -1.66 + i * 0.342,
    );
  }
  for (const k of [-1, 1]) {
    box(
      "woven-band-" + k,
      0.065,
      0.008,
      1.42,
      0xffce82,
      0.3 + k * 0.89,
      0.044,
      0.85,
    );
    box(
      "woven-line-" + k,
      0.028,
      0.008,
      1.42,
      0xffefba,
      0.3 + k * 0.79,
      0.044,
      0.85,
    );
  }
  box("shelf", 0.32, 0.08, 2.66, 0x714154, -2, 2.24, 0.18);
  for (let i = 0; i < 13; i++) {
    const h = 0.18 + (i % 3) * 0.048;
    box(
      "book-" + i,
      0.19,
      h,
      0.106,
      [0xe9665a, 0xffc345, 0x48bda2, 0x57528c][i % 4],
      -2,
      2.28 + h / 2,
      -0.98 + i * 0.13,
    );
  }
  for (let i = 0; i < 14; i++) {
    const bulb = sphere(
      "bulb-" + i,
      0.045,
      i % 2 ? 0xffb149 : 0xffefa8,
      -2.08,
      2.2 - 0.09 * Math.abs(Math.sin(i * 0.72)),
      1.86 - i * 0.277,
    );
    bulb.material = material(0xffca75).clone();
    (bulb.material as Three.MeshStandardMaterial).emissive.setHex(
      i % 2 ? 0xff982a : 0xffdb81,
    );
  }
  const glow = new three.PointLight(0xffb068, 1.4, 3);
  glow.position.set(-1.68, 1.95, 0.52);
  scene.add(glow);
  for (let i = 0; i < 4; i++) {
    const line = box(
      "code-line-" + i,
      0.13 + (i % 3) * 0.07,
      0.026,
      0.01,
      0xfaffc2,
      -0.11 + (i % 3) * 0.035,
      0.108 - i * 0.067,
      0.064,
      monitor,
    );
    line.material = material(0xd4ffe7).clone();
    line.material.emissive.setHex(i % 2 ? 0x46ebd1 : 0xffeaab);
  }
  for (let i = 0; i < 4; i++)
    box(
      "quilt-" + i,
      1.13,
      0.01,
      0.036,
      0xffcb8e,
      0,
      0.61,
      0.57 + i * 0.08,
      bed,
    );
  const agentLayer = group("agents");
  const agents = createAgentStage(three, agentLayer);

  return { scene, camera, hemisphere, keyLight, clouds, agents };
}

function disposeSceneObjects(scene: Three.Scene) {
  const geometries = new Set<Three.BufferGeometry>();
  const materials = new Set<Three.Material>();
  scene.traverse((object) => {
    const mesh = object as Three.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const item of list) if (item) materials.add(item);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const item of materials) item.dispose();
}

function attr(element: Element, name: string, value: string) {
  element.setAttribute(name, value);
}

function detectReducedMotion(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view || typeof view.matchMedia !== "function") return false;
  try {
    return Boolean(view.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

type StageDom = {
  root: HTMLElement;
  style: HTMLStyleElement;
  dayEl: HTMLElement;
  cashEl: HTMLElement;
  staffEl: HTMLElement;
  activityEl: HTMLElement;
  ambientEl: HTMLElement;
  allocationEl: HTMLElement;
};

function createStageDom(
  doc: Document,
  canvas: HTMLCanvasElement,
  reduced: boolean,
): StageDom {
  const style = doc.createElement("style");
  attr(style, "data-renderer-style", "stage");
  style.textContent = STAGE_CSS;

  const root = doc.createElement("div");
  root.className = "hd-stage";
  attr(root, "data-renderer", "stage");
  attr(root, "role", "group");
  attr(root, "aria-label", "Bedroom studio");
  attr(root, "data-reduced-motion", String(reduced));
  root.appendChild(canvas);

  const readout = doc.createElement("div");
  readout.className = "hd-stage-readout";
  const dayEl = doc.createElement("span");
  attr(dayEl, "data-scene", "day");
  const cashEl = doc.createElement("strong");
  attr(cashEl, "data-scene", "cash");
  const staffEl = doc.createElement("em");
  attr(staffEl, "data-scene", "staff");
  const activityEl = doc.createElement("span");
  attr(activityEl, "data-scene", "activity");
  const ambientEl = doc.createElement("span");
  attr(ambientEl, "data-scene", "ambient");
  const allocationEl = doc.createElement("span");
  attr(allocationEl, "data-scene", "allocation");
  readout.appendChild(dayEl);
  readout.appendChild(cashEl);
  readout.appendChild(staffEl);
  readout.appendChild(activityEl);
  readout.appendChild(ambientEl);
  readout.appendChild(allocationEl);
  root.appendChild(readout);

  return {
    root,
    style,
    dayEl,
    cashEl,
    staffEl,
    activityEl,
    ambientEl,
    allocationEl,
  };
}

/**
 * Three.js toy-room stage. Builds the bedroom entirely from procedural
 * primitives (no external art), reads only the frozen Scene, falls back to
 * the CSS room or text renderer when WebGL/Three.js is missing or lost, and
 * honours reduced-motion preferences.
 */
export function createStageRenderer(options: StageOptions = {}): StageRenderer {
  let doc: Document | null = null;
  let container: HTMLElement | null = null;
  let mounted = false;
  let activeKind: "stage" | "fallback" | null = null;
  let lastScene: Scene | null = null;
  let reduced = false;

  let ready: Promise<void> = Promise.resolve();
  let resolveReady: (() => void) | null = null;
  let generation = 0;

  let root: HTMLElement | null = null;
  let style: HTMLStyleElement | null = null;
  let dayEl: HTMLElement | null = null;
  let cashEl: HTMLElement | null = null;
  let staffEl: HTMLElement | null = null;
  let activityEl: HTMLElement | null = null;
  let ambientEl: HTMLElement | null = null;
  let allocationEl: HTMLElement | null = null;

  let gl: WebGLLike | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let threeRef: ThreeModule | null = null;
  let rig: RoomRig | null = null;
  let rafId: number | null = null;
  let clockSeconds = 0;
  let fallback: Renderer | null = null;

  function beginReady(): Promise<void> {
    let settle: () => void = () => {};
    ready = new Promise<void>((resolve) => {
      settle = resolve;
    });
    resolveReady = settle;
    return ready;
  }

  function finishReady() {
    const settle = resolveReady;
    resolveReady = null;
    settle?.();
  }

  function stopLoop() {
    if (rafId === null) return;
    doc?.defaultView?.cancelAnimationFrame?.(rafId);
    rafId = null;
  }

  function startLoop() {
    if (reduced || rafId !== null || activeKind !== "stage") return;
    const view = doc?.defaultView;
    const request = view?.requestAnimationFrame?.bind(view);
    if (!request) return;
    let lastFrame: number | null = null;
    const frame = (time: number) => {
      rafId = null;
      if (!mounted || activeKind !== "stage") return;
      const delta =
        lastFrame === null ? 16 : Math.min(64, Math.max(0, time - lastFrame));
      lastFrame = time;
      clockSeconds += delta / 1000;
      if (rig) {
        rig.clouds.forEach((cloud, index) => {
          cloud.position.x += delta * 0.00022 * (1 + index * 0.12);
          if (cloud.position.x > 0.42) cloud.position.x = -0.42;
        });
        if (lastScene) rig.agents.update(lastScene, clockSeconds, reduced);
      }
      try {
        if (gl && rig) gl.render(rig.scene, rig.camera);
      } catch {
        fallbackFromStage();
        return;
      }
      if (mounted && activeKind === "stage") rafId = request(frame);
    };
    rafId = request(frame);
  }

  let observer: ResizeObserver | undefined;
  function resizeStage() {
    if (!gl || !rig || !container) return;
    const width = Math.max(1, Number(container.clientWidth) || 640);
    const height = Math.max(1, Number(container.clientHeight) || 360);
    const aspect = width / height;
    const halfHeight = options.transparent
      ? Math.max(2.74, 3.42 / aspect)
      : 2.9;
    rig.camera.left = -halfHeight * aspect;
    rig.camera.right = halfHeight * aspect;
    rig.camera.top = halfHeight;
    rig.camera.bottom = -halfHeight;
    rig.camera.updateProjectionMatrix();
    const screen = rig.scene.getObjectByName("monitor-screen");
    if (options.onMonitorPosition && screen && threeRef) {
      rig.camera.updateMatrixWorld();
      const point = screen
        .getWorldPosition(new threeRef.Vector3())
        .project(rig.camera);
      options.onMonitorPosition((1 + point.x) / 2, (1 - point.y) / 2);
    }
    const ratio = doc?.defaultView?.devicePixelRatio;
    if (ratio && typeof gl.setPixelRatio === "function")
      gl.setPixelRatio(Math.min(Math.max(ratio, 1), 2));
    gl.setSize(width, height, false);
  }

  function applyMood(scene: Scene) {
    if (!rig || !threeRef) return;
    const mood = MOODS[scene.dayMood] ?? MOODS.morning;
    const background = rig.scene.background;
    if (background instanceof threeRef.Color)
      background.setHex(mood.background);
    rig.hemisphere.color.setHex(mood.hemisphereSky);
    rig.hemisphere.groundColor.setHex(mood.hemisphereGround);
    rig.hemisphere.intensity = mood.hemisphereIntensity + 0.85;
    rig.keyLight.color.setHex(mood.key);
    rig.keyLight.intensity = mood.keyIntensity + 0.6;
    const sky = rig.scene.getObjectByName("sky") as Three.Mesh | undefined;
    if (sky && !Array.isArray(sky.material)) {
      (sky.material as Three.MeshStandardMaterial).color.setHex(mood.sky);
    }
  }

  function renderStage(scene: Scene) {
    if (
      !root ||
      !dayEl ||
      !cashEl ||
      !staffEl ||
      !activityEl ||
      !ambientEl ||
      !allocationEl
    )
      throw Error("Stage renderer is not mounted; call mount() first");
    const parts = readoutParts(scene);
    dayEl.textContent = parts.dayLine;
    cashEl.textContent = parts.cash;
    staffEl.textContent = parts.staffLine;
    activityEl.textContent = parts.activity;
    ambientEl.textContent = parts.ambient;
    allocationEl.textContent = parts.allocation;
    attr(root, "aria-label", `${scene.room} studio`);
    attr(root, "data-day", String(scene.day));
    attr(root, "data-activity", scene.activity);
    attr(root, "data-ambient", scene.ambient);
    attr(root, "data-props", scene.props.join(","));
    attr(root, "data-staff-present", String(scene.visibleStaff.length));
    attr(root, "data-allocation", scene.allocation?.id ?? "none");
    attr(
      root,
      "data-deadline-risk",
      scene.allocation?.deadlineRiskLabel ?? "none",
    );
    applyMood(scene);
    if (rig && gl) {
      for (let i = 0; i < 4; i++) {
        const award = rig.scene.getObjectByName(`shipped-${i}`);
        if (award) award.visible = i < scene.completedCount;
      }
      const plant = rig.scene.getObjectByName("plant");
      if (plant) plant.visible = scene.props.includes("plant");
      rig.scene.userData.dayMood = scene.dayMood;
      rig.agents.update(scene, clockSeconds, reduced);
      try {
        gl.render(rig.scene, rig.camera);
      } catch {
        fallbackFromStage();
      }
    }
  }

  function clearStageState() {
    root = null;
    style = null;
    dayEl = null;
    cashEl = null;
    staffEl = null;
    activityEl = null;
    ambientEl = null;
    allocationEl = null;
    gl = null;
    canvas = null;
    threeRef = null;
    rig = null;
  }

  function teardownStage() {
    observer?.disconnect();
    observer = undefined;
    stopLoop();
    if (canvas) canvas.removeEventListener("webglcontextlost", onContextLost);
    if (gl) {
      try {
        gl.dispose();
      } catch {
        // A lost context may already be gone; cleanup continues.
      }
    }
    if (rig) disposeSceneObjects(rig.scene);
    root?.remove();
    style?.remove();
    clearStageState();
  }

  function mountFallback() {
    if (!doc || !container) throw Error("Stage renderer needs a document");
    const targetDoc = doc;
    const target = container;
    const candidates: Array<() => Renderer> = options.fallback
      ? [options.fallback, () => createTextRenderer({ document: targetDoc })]
      : [
          () => createRoomRenderer({ document: targetDoc }),
          () => createTextRenderer({ document: targetDoc }),
        ];
    let lastError: unknown = null;
    for (const make of candidates) {
      let candidate: Renderer | null = null;
      try {
        candidate = make();
        candidate.mount(target);
        fallback = candidate;
        activeKind = "fallback";
        if (lastScene) candidate.render(lastScene);
        return;
      } catch (error) {
        lastError = error;
        if (candidate) {
          try {
            candidate.dispose();
          } catch {
            // Ignore a half-mounted fallback; try the next one.
          }
        }
      }
    }
    throw lastError instanceof Error
      ? lastError
      : Error("No fallback renderer available");
  }

  function fallbackFromStage() {
    if (!mounted || activeKind !== "stage") return;
    activeKind = null;
    teardownStage();
    if (!fallback) mountFallback();
  }

  function onContextLost(event: Event) {
    if (!mounted || activeKind !== "stage") return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    fallbackFromStage();
  }

  function tryActivateStage(three: ThreeModule) {
    let createdGl: WebGLLike | null = null;
    let createdRig: RoomRig | null = null;
    let createdDom: StageDom | null = null;
    try {
      const candidate = doc!.createElement("canvas");
      const factory =
        options.webgl ??
        ((module: ThreeModule, element: HTMLCanvasElement) =>
          new module.WebGLRenderer({
            canvas: element,
            alpha: options.transparent ?? false,
            antialias: true,
          }) as unknown as WebGLLike);
      createdGl = factory(three, candidate);
      const stageCanvas = createdGl.domElement ?? candidate;
      createdRig = buildRoom(three);
      if (options.transparent) createdRig.scene.background = null;
      createdDom = createStageDom(doc!, stageCanvas, reduced);

      if (fallback) {
        fallback.dispose();
        fallback = null;
        activeKind = null;
      }
      doc!.head.appendChild(createdDom.style);
      container!.appendChild(createdDom.root);

      root = createdDom.root;
      style = createdDom.style;
      dayEl = createdDom.dayEl;
      cashEl = createdDom.cashEl;
      staffEl = createdDom.staffEl;
      activityEl = createdDom.activityEl;
      ambientEl = createdDom.ambientEl;
      allocationEl = createdDom.allocationEl;
      gl = createdGl;
      canvas = stageCanvas;
      threeRef = three;
      rig = createdRig;
      activeKind = "stage";
      stageCanvas.addEventListener("webglcontextlost", onContextLost);

      resizeStage();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => {
          if (activeKind !== "stage") return;
          try {
            resizeStage();
            if (lastScene && gl && rig) gl.render(rig.scene, rig.camera);
          } catch {
            fallbackFromStage();
          }
        });
        observer.observe(container!);
      }
      if (lastScene) renderStage(lastScene);
      startLoop();
    } catch {
      if (createdDom) {
        createdDom.root.remove();
        createdDom.style.remove();
      }
      if (createdRig) disposeSceneObjects(createdRig.scene);
      if (createdGl) {
        try {
          createdGl.dispose();
        } catch {
          // Ignore cleanup failures while falling back.
        }
      }
      clearStageState();
      activeKind = null;
      if (!fallback) mountFallback();
    }
  }

  function mount(target: HTMLElement) {
    if (mounted) throw Error("Stage renderer is already mounted");
    const foundDoc = options.document ?? globalThis.document;
    if (!foundDoc) throw Error("Stage renderer needs a document");
    doc = foundDoc;
    container = target;
    mounted = true;
    lastScene = null;
    clockSeconds = 0;
    reduced = options.reducedMotion ?? detectReducedMotion(foundDoc);
    generation += 1;
    const mine = generation;

    if (options.three === undefined) {
      void beginReady();
      mountFallback();
      const load =
        options.loadThree ?? (() => import("three") as Promise<ThreeModule>);
      void load()
        .then((module) => {
          if (!mounted || generation !== mine || activeKind === "stage") return;
          tryActivateStage(module);
        })
        .catch(() => {
          // Missing Three.js leaves the CSS/text fallback in place.
        })
        .finally(() => {
          if (generation === mine) finishReady();
        });
    } else if (options.three === null) {
      ready = Promise.resolve();
      mountFallback();
    } else {
      ready = Promise.resolve();
      tryActivateStage(options.three);
    }
  }

  function render(scene: Scene) {
    if (!mounted)
      throw Error("Stage renderer is not mounted; call mount() first");
    lastScene = scene;
    if (activeKind === "stage") renderStage(scene);
    else if (activeKind === "fallback" && fallback) fallback.render(scene);
  }

  function dispose() {
    stopLoop();
    if (activeKind === "stage" || gl || root) teardownStage();
    if (fallback) {
      try {
        fallback.dispose();
      } catch {
        // Dispose is best-effort, but clear our reference either way.
      }
      fallback = null;
    }
    activeKind = null;
    lastScene = null;
    mounted = false;
    container = null;
    doc = null;
    generation += 1;
    finishReady();
    ready = Promise.resolve();
  }

  return {
    kind: "stage",
    mount,
    render,
    dispose,
    get ready() {
      return ready;
    },
  };
}
