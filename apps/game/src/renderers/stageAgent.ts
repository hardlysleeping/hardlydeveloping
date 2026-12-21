import type * as Three from "three";
import {
  AGENT_BEHAVIOR_TIMINGS,
  AGENT_STATION_SPOTS,
  agentPhaseOffset,
  agentRouteBetween,
  resolveAgentBehavior,
  stationForAgent,
  type AgentAct,
  type Point2,
  type StageStation,
} from "./agentAnimation.ts";
import type { AgentView, Scene } from "./scene.ts";

type ThreeModule = typeof import("three");

type MaterialOptions = {
  roughness?: number;
  metalness?: number;
  transparent?: boolean;
  opacity?: number;
};

type Cue = {
  group: Three.Group;
};

type AgentRig = {
  id: string;
  group: Three.Group;
  head: Three.Mesh;
  leftArm: Three.Group;
  rightArm: Three.Group;
  leftLeg: Three.Group;
  rightLeg: Three.Group;
  thought: Three.Group;
  holdCue: Three.Group;
  sleepCue: Three.Group;
  cheerCue: Three.Group;
  carry: Three.Mesh;
};

type MoveState = {
  points: readonly Point2[];
  lengths: readonly number[];
  total: number;
  startedAt: number;
  duration: number;
  startY: number;
  endY: number;
};

type Runtime = {
  rig: AgentRig;
  targetStation: StageStation | null;
  settledStation: StageStation | null;
  x: number;
  z: number;
  y: number;
  yaw: number;
  move: MoveState | null;
  lastCompleted: number | null;
  cheerStartedAt: number | null;
};

export type AgentStage = {
  readonly layer: Three.Group;
  update: (scene: Scene, clock: number, reduced: boolean) => void;
};

type Palette = Readonly<{
  hoodie: number;
  skin: number;
  hair: number;
  badge: number;
  trousers: number;
}>;

const FOUNDER_PALETTE: Palette = Object.freeze({
  hoodie: 0x2a9d8f,
  skin: 0xc98f6b,
  hair: 0x33241f,
  badge: 0xffd166,
  trousers: 0x2c4157,
});

const STAFF_PALETTES: readonly Palette[] = Object.freeze([
  Object.freeze({
    hoodie: 0xd98a5f,
    skin: 0xb97c5c,
    hair: 0x4a2f24,
    badge: 0xf2e6c9,
    trousers: 0x394a5e,
  }),
  Object.freeze({
    hoodie: 0x7c6bb0,
    skin: 0xe0b08d,
    hair: 0x1f1b2e,
    badge: 0xf2e6c9,
    trousers: 0x3b4250,
  }),
  Object.freeze({
    hoodie: 0x5f8fb8,
    skin: 0x8f5d45,
    hair: 0x221915,
    badge: 0xf2e6c9,
    trousers: 0x37404a,
  }),
]);

function idNumber(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function paletteFor(id: string): Palette {
  if (id === "stf_founder") return FOUNDER_PALETTE;
  return STAFF_PALETTES[idNumber(id) % STAFF_PALETTES.length];
}

function isFounder(id: string): boolean {
  return id === "stf_founder";
}

export function createAgentStage(
  three: ThreeModule,
  parent: Three.Object3D,
): AgentStage {
  const layer = new three.Group();
  layer.name = "agents";
  layer.userData = Object.freeze({
    role: "autonomous-agents",
    controllable: false,
  });
  parent.add(layer);

  const materialCache = new Map<string, Three.MeshStandardMaterial>();
  const material = (color: number, opts: MaterialOptions = {}) => {
    const key = [
      color,
      opts.transparent ? "t" : "o",
      opts.opacity ?? 1,
      opts.roughness ?? 0.85,
    ].join(":");
    let found = materialCache.get(key);
    if (!found) {
      found = new three.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.85,
        metalness: 0.02,
        flatShading: true,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
      });
      materialCache.set(key, found);
    }
    return found;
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
    owner: Three.Object3D,
    opts?: MaterialOptions,
  ) => {
    const mesh = new three.Mesh(
      new three.BoxGeometry(width, height, depth),
      material(color, opts),
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    owner.add(mesh);
    return mesh;
  };

  const sphere = (
    name: string,
    radius: number,
    color: number,
    x: number,
    y: number,
    z: number,
    owner: Three.Object3D,
    opts?: MaterialOptions,
  ) => {
    const mesh = new three.Mesh(
      new three.SphereGeometry(radius, 12, 9),
      material(color, opts),
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    owner.add(mesh);
    return mesh;
  };

  function createRig(agent: AgentView): AgentRig {
    const id = String(agent.id);
    const founder = isFounder(id);
    const palette = paletteFor(id);
    const group = new three.Group();
    group.name = `agent-${id}`;
    group.visible = false;
    group.userData = Object.freeze({
      agentId: id,
      staffId: id,
      controllable: false,
      founder,
      founderDevAgent: founder,
      identity: founder ? "founder-dev-agent" : "agent-person",
    });
    layer.add(group);

    const leg = (side: "left" | "right", x: number) => {
      const pivot = new three.Group();
      pivot.name = `agent-${id}-leg-${side}`;
      pivot.position.set(x, 0.48, 0);
      box(
        `agent-${id}-leg-${side}-mesh`,
        0.14,
        0.46,
        0.16,
        palette.trousers,
        0,
        -0.23,
        0,
        pivot,
      );
      box(
        `agent-${id}-shoe-${side}`,
        0.15,
        0.09,
        0.22,
        0x2b2523,
        0,
        -0.44,
        0.04,
        pivot,
      );
      group.add(pivot);
      return pivot;
    };
    const leftLeg = leg("left", -0.11);
    const rightLeg = leg("right", 0.11);

    box(
      `agent-${id}-torso`,
      0.42,
      0.5,
      0.24,
      palette.hoodie,
      0,
      0.72,
      0,
      group,
    );
    box(
      `agent-${id}-hood`,
      0.34,
      0.14,
      0.2,
      palette.hoodie,
      0,
      0.94,
      0.06,
      group,
    );
    const head = box(
      `agent-${id}-head`,
      0.26,
      0.26,
      0.24,
      palette.skin,
      0,
      1.15,
      0,
      group,
    ) as unknown as Three.Mesh;
    box(
      `agent-${id}-hair`,
      0.29,
      0.12,
      0.27,
      palette.hair,
      0,
      1.29,
      0.01,
      group,
    );
    box(
      `agent-${id}-eye-left`,
      0.04,
      0.05,
      0.02,
      0x1c1a1c,
      -0.065,
      1.16,
      -0.125,
      group,
    );
    box(
      `agent-${id}-eye-right`,
      0.04,
      0.05,
      0.02,
      0x1c1a1c,
      0.065,
      1.16,
      -0.125,
      group,
    );

    if (founder) {
      const headset = new three.Group();
      headset.name = `agent-${id}-headset`;
      headset.userData = Object.freeze({
        devAgentGear: true,
        founderDevAgent: true,
      });
      headset.position.set(0, 1.18, 0);
      box(
        `agent-${id}-headset-band`,
        0.34,
        0.05,
        0.06,
        0x27343b,
        0,
        0.15,
        0,
        headset,
      );
      box(
        `agent-${id}-headset-left`,
        0.07,
        0.16,
        0.1,
        0x27343b,
        -0.17,
        0.02,
        0,
        headset,
      );
      box(
        `agent-${id}-headset-right`,
        0.07,
        0.16,
        0.1,
        0x27343b,
        0.17,
        0.02,
        0,
        headset,
      );
      box(
        `agent-${id}-headset-mic`,
        0.04,
        0.04,
        0.16,
        0x27343b,
        -0.16,
        -0.08,
        -0.1,
        headset,
      );
      group.add(headset);
    }

    const arm = (side: "left" | "right", x: number) => {
      const pivot = new three.Group();
      pivot.name = `agent-${id}-arm-${side}`;
      pivot.position.set(x, 0.9, 0);
      box(
        `agent-${id}-sleeve-${side}`,
        0.11,
        0.4,
        0.12,
        palette.hoodie,
        0,
        -0.2,
        0,
        pivot,
      );
      sphere(
        `agent-${id}-hand-${side}`,
        0.055,
        palette.skin,
        0,
        -0.42,
        0,
        pivot,
      );
      group.add(pivot);
      return pivot;
    };
    const leftArm = arm("left", -0.27);
    const rightArm = arm("right", 0.27);

    const badge = box(
      founder ? `agent-${id}-dev-badge` : `agent-${id}-badge`,
      0.16,
      0.1,
      0.035,
      palette.badge,
      0.08,
      0.78,
      -0.135,
      group,
      { roughness: 0.6 },
    );
    badge.userData = Object.freeze({
      founderDevAgent: founder,
      label: founder ? "DEV" : String(agent.role),
      staffId: id,
    });
    box(
      `agent-${id}-lanyard`,
      0.04,
      0.18,
      0.02,
      0x27343b,
      0.08,
      0.86,
      -0.13,
      group,
    );

    const carry = box(
      `agent-${id}-carry`,
      0.24,
      0.04,
      0.18,
      0xfaf3e3,
      0.14,
      0.9,
      -0.3,
      group,
    );
    carry.visible = false;

    const thought = new three.Group();
    thought.name = `agent-${id}-thought-cue`;
    thought.position.set(0.06, 1.72, -0.06);
    thought.userData = Object.freeze({ cue: "thought" });
    sphere(`agent-${id}-thought-main`, 0.14, 0xfffdf5, 0.05, 0.04, 0, thought, {
      roughness: 1,
    });
    sphere(
      `agent-${id}-thought-mid`,
      0.07,
      0xfffdf5,
      -0.07,
      -0.1,
      -0.04,
      thought,
      { roughness: 1 },
    );
    sphere(
      `agent-${id}-thought-tail`,
      0.045,
      0xfffdf5,
      -0.11,
      -0.18,
      -0.08,
      thought,
      { roughness: 1 },
    );
    sphere(
      `agent-${id}-thought-dot`,
      0.04,
      0x7bb9d9,
      0.07,
      0.05,
      -0.13,
      thought,
    );
    thought.visible = false;
    group.add(thought);

    const holdCue = new three.Group();
    holdCue.name = `agent-${id}-hold-cue`;
    holdCue.position.set(0, 1.78, -0.05);
    holdCue.userData = Object.freeze({ cue: "hold", label: "On hold" });
    box(
      `agent-${id}-hold-back`,
      0.42,
      0.32,
      0.06,
      0x27343b,
      0,
      0,
      0.02,
      holdCue,
      { roughness: 0.5 },
    );
    box(
      `agent-${id}-hold-bar-left`,
      0.08,
      0.2,
      0.05,
      0xffb347,
      -0.08,
      0,
      -0.03,
      holdCue,
    );
    box(
      `agent-${id}-hold-bar-right`,
      0.08,
      0.2,
      0.05,
      0xffb347,
      0.08,
      0,
      -0.03,
      holdCue,
    );
    holdCue.visible = false;
    group.add(holdCue);

    const sleepCue = new three.Group();
    sleepCue.name = `agent-${id}-sleep-cue`;
    sleepCue.position.set(0.3, 1.68, 0.02);
    sleepCue.userData = Object.freeze({ cue: "sleep" });
    box(
      `agent-${id}-sleep-top`,
      0.24,
      0.05,
      0.04,
      0xbcd8ff,
      0,
      0.14,
      0,
      sleepCue,
    );
    const diagonal = box(
      `agent-${id}-sleep-mid`,
      0.26,
      0.05,
      0.04,
      0xbcd8ff,
      0,
      0,
      0,
      sleepCue,
    );
    diagonal.rotation.z = 0.65;
    box(
      `agent-${id}-sleep-bottom`,
      0.24,
      0.05,
      0.04,
      0xbcd8ff,
      0,
      -0.14,
      0,
      sleepCue,
    );
    sleepCue.visible = false;
    group.add(sleepCue);

    const cheerCue = new three.Group();
    cheerCue.name = `agent-${id}-cheer-cue`;
    cheerCue.position.set(0, 1.82, 0);
    cheerCue.userData = Object.freeze({ cue: "cheer" });
    for (const [index, x, y] of [
      [0, -0.26, 0.08],
      [1, 0.26, 0.1],
      [2, 0, 0.19],
    ] as const) {
      const star = new three.Mesh(
        new three.OctahedronGeometry(0.09),
        material(0xffd166, { roughness: 0.4 }),
      );
      star.name = `agent-${id}-cheer-star-${index}`;
      star.position.set(x, y, 0);
      cheerCue.add(star);
    }
    cheerCue.visible = false;
    group.add(cheerCue);

    return {
      id,
      group,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      thought,
      holdCue,
      sleepCue,
      cheerCue,
      carry,
    };
  }

  const rigs = new Map<string, Runtime>();

  function ensureRuntime(agent: AgentView): Runtime {
    const id = String(agent.id);
    const existing = rigs.get(id);
    if (existing) return existing;
    const runtime: Runtime = {
      rig: createRig(agent),
      targetStation: null,
      settledStation: null,
      x: AGENT_STATION_SPOTS.desk.x,
      z: AGENT_STATION_SPOTS.desk.z,
      y: AGENT_STATION_SPOTS.desk.y,
      yaw: 0,
      move: null,
      lastCompleted: null,
      cheerStartedAt: null,
    };
    rigs.set(id, runtime);
    return runtime;
  }

  function desiredPosition(station: StageStation, slot: number) {
    const spot = AGENT_STATION_SPOTS[station];
    return Object.freeze({
      x: spot.x + slot * 0.36,
      z: spot.z + slot * 0.14,
      y: spot.y,
      yaw: spot.yaw,
    });
  }

  function hide(runtime: Runtime) {
    runtime.rig.group.visible = false;
    runtime.targetStation = null;
    runtime.settledStation = null;
    runtime.move = null;
    runtime.lastCompleted = null;
    runtime.cheerStartedAt = null;
  }

  function startMove(
    from: StageStation,
    to: StageStation,
    startX: number,
    startZ: number,
    startY: number,
    end: { x: number; z: number; y: number },
    clock: number,
  ): MoveState {
    const route = agentRouteBetween(from, to);
    const middle = route.slice(1, -1);
    const points: Point2[] = [
      Object.freeze({ x: startX, z: startZ }),
      ...middle,
      Object.freeze({ x: end.x, z: end.z }),
    ];
    const lengths: number[] = [];
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
      const dx = points[index].x - points[index - 1].x;
      const dz = points[index].z - points[index - 1].z;
      const length = Math.hypot(dx, dz);
      lengths.push(length);
      total += length;
    }
    const duration = Math.max(
      AGENT_BEHAVIOR_TIMINGS.minMoveSeconds,
      total / AGENT_BEHAVIOR_TIMINGS.moveSpeed,
    );
    return {
      points,
      lengths,
      total,
      startedAt: clock,
      duration,
      startY,
      endY: end.y,
    };
  }

  function moveAlong(
    move: MoveState,
    clock: number,
  ): {
    x: number;
    z: number;
    y: number;
    yaw: number;
    arrived: boolean;
  } {
    const raw = (clock - move.startedAt) / move.duration;
    const t = Math.min(1, Math.max(0, raw));
    if (t >= 1) {
      const last = move.points[move.points.length - 1];
      const prev = move.points[move.points.length - 2];
      const dx = last.x - prev.x;
      const dz = last.z - prev.z;
      return {
        x: last.x,
        z: last.z,
        y: move.endY,
        yaw: Math.atan2(-dx, -dz) || 0,
        arrived: true,
      };
    }
    let distance = t * move.total;
    for (let index = 0; index < move.lengths.length; index += 1) {
      const length = move.lengths[index];
      if (distance <= length || index === move.lengths.length - 1) {
        const fraction = length > 0 ? Math.min(1, distance / length) : 0;
        const from = move.points[index];
        const to = move.points[index + 1];
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        return {
          x: from.x + dx * fraction,
          z: from.z + dz * fraction,
          y: move.startY + (move.endY - move.startY) * t,
          yaw: length > 0 ? Math.atan2(-dx, -dz) : 0,
          arrived: false,
        };
      }
      distance -= length;
    }
    const last = move.points[move.points.length - 1];
    return { x: last.x, z: last.z, y: move.endY, yaw: 0, arrived: true };
  }

  function poseForAct(act: AgentAct, clock: number, seated: boolean) {
    let bob = 0;
    let lean = 0;
    let leftArm = 0;
    let rightArm = 0;
    let leftLeg = seated ? 1.05 : 0;
    let rightLeg = seated ? 1.05 : 0;
    let headTilt = 0;
    const wave = Math.sin(clock * 11);
    switch (act) {
      case "typing":
        leftLeg = 1.05;
        rightLeg = 1.05;
        leftArm = 1.0 + wave * 0.22;
        rightArm = 1.0 - wave * 0.22;
        bob = Math.sin(clock * 4) * 0.01;
        headTilt = Math.sin(clock * 2) * 0.06;
        break;
      case "hold":
        leftArm = 0.55 + Math.sin(clock * 8) * 0.14;
        rightArm = 0.55 - Math.sin(clock * 8) * 0.14;
        rightLeg = Math.max(0, Math.sin(clock * 8)) * 0.08;
        bob = Math.sin(clock * 2.4) * 0.015;
        headTilt = Math.sin(clock * 1.6) * 0.08;
        break;
      case "relax":
        leftLeg = 1.15;
        rightLeg = 1.15;
        leftArm = 0.35 + Math.sin(clock * 1.4) * 0.05;
        rightArm = 0.35 - Math.sin(clock * 1.4) * 0.05;
        lean = 0.06;
        bob = Math.sin(clock * 1.6) * 0.018;
        headTilt = Math.sin(clock * 0.9) * 0.06;
        break;
      case "stretch":
        leftLeg = seated ? 1.15 : 0;
        rightLeg = leftLeg;
        leftArm = 2.85 + Math.sin(clock * 2.2) * 0.1;
        rightArm = 2.85 - Math.sin(clock * 2.2) * 0.1;
        bob = 0.04 + Math.sin(clock * 2.2) * 0.02;
        lean = -0.08;
        break;
      case "slump":
        lean = 0.32;
        headTilt = 0.4;
        leftArm = 0.15;
        rightArm = 0.15;
        bob = -0.05;
        break;
      case "sleep":
        leftLeg = 1.25;
        rightLeg = 1.25;
        lean = 0.58;
        headTilt = 0.55;
        leftArm = 0.18;
        rightArm = 0.18;
        bob = -0.12 + Math.sin(clock * 1.1) * 0.015;
        break;
      case "cheer":
        leftArm = 2.9 + Math.sin(clock * 9) * 0.18;
        rightArm = 2.9 - Math.sin(clock * 9) * 0.18;
        bob = Math.abs(Math.sin(clock * 7)) * 0.12;
        headTilt = -0.08;
        break;
      case "walk":
        leftLeg = wave * 0.55;
        rightLeg = -wave * 0.55;
        leftArm = -wave * 0.5;
        rightArm = wave * 0.5;
        bob = Math.abs(wave) * 0.045;
        break;
    }
    return {
      bob,
      lean,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      headTilt,
    };
  }

  function applyRig(
    runtime: Runtime,
    pose: ReturnType<typeof poseForAct>,
    cues: {
      thought: boolean;
      hold: boolean;
      zzz: boolean;
      cheer: boolean;
      carry: boolean;
    },
  ) {
    const rig = runtime.rig;
    rig.group.position.set(runtime.x, runtime.y + pose.bob, runtime.z);
    rig.group.rotation.y = runtime.yaw;
    rig.group.rotation.x = pose.lean;
    rig.leftArm.rotation.x = pose.leftArm;
    rig.rightArm.rotation.x = pose.rightArm;
    rig.leftLeg.rotation.x = pose.leftLeg;
    rig.rightLeg.rotation.x = pose.rightLeg;
    rig.head.rotation.z = pose.headTilt * 0.4;
    rig.thought.visible = cues.thought;
    rig.holdCue.visible = cues.hold;
    rig.sleepCue.visible = cues.zzz;
    rig.cheerCue.visible = cues.cheer;
    rig.carry.visible = cues.carry;
  }

  function update(scene: Scene, clock: number, reduced: boolean) {
    const counts = new Map<StageStation, number>();
    const placements = new Map<
      string,
      { station: StageStation; slot: number }
    >();
    for (const agent of scene.agents) {
      const station = stationForAgent(agent);
      const slot = counts.get(station) ?? 0;
      counts.set(station, slot + 1);
      placements.set(String(agent.id), { station, slot });
    }
    for (const runtime of rigs.values()) {
      if (!placements.has(runtime.rig.id)) hide(runtime);
    }
    for (const agent of scene.agents) {
      const id = String(agent.id);
      const placement = placements.get(id)!;
      const runtime = ensureRuntime(agent);
      const rig = runtime.rig;
      rig.group.visible = true;
      rig.group.userData = {
        ...rig.group.userData,
        staffId: id,
        name: String(agent.name),
        role: String(agent.role),
        founder: isFounder(id),
        founderDevAgent: isFounder(id),
        identity: isFounder(id) ? "founder-dev-agent" : "agent-person",
        controllable: false,
      };
      const desired = desiredPosition(placement.station, placement.slot);

      if (
        !reduced &&
        runtime.lastCompleted !== null &&
        scene.completedCount > runtime.lastCompleted
      ) {
        runtime.cheerStartedAt = clock;
      }
      runtime.lastCompleted = scene.completedCount;

      if (runtime.targetStation === null) {
        runtime.targetStation = placement.station;
        runtime.settledStation = placement.station;
        runtime.x = desired.x;
        runtime.z = desired.z;
        runtime.y = desired.y;
        runtime.yaw = desired.yaw;
        runtime.move = null;
      } else if (runtime.targetStation !== placement.station) {
        const from = runtime.settledStation ?? runtime.targetStation;
        runtime.targetStation = placement.station;
        runtime.settledStation = placement.station;
        if (reduced) {
          runtime.x = desired.x;
          runtime.z = desired.z;
          runtime.y = desired.y;
          runtime.yaw = desired.yaw;
          runtime.move = null;
        } else {
          runtime.move = startMove(
            from,
            placement.station,
            runtime.x,
            runtime.z,
            runtime.y,
            desired,
            clock,
          );
        }
      } else if (runtime.move === null && runtime.cheerStartedAt === null) {
        runtime.x = desired.x;
        runtime.z = desired.z;
        runtime.y = desired.y;
        runtime.yaw = desired.yaw;
      }

      let moving = false;
      if (runtime.move) {
        const along = moveAlong(runtime.move, clock);
        runtime.x = along.x;
        runtime.z = along.z;
        runtime.y = along.y;
        runtime.yaw = along.yaw;
        moving = !along.arrived;
        if (along.arrived) {
          runtime.move = null;
          moving = false;
          runtime.yaw = desired.yaw;
        }
      }

      const station = runtime.targetStation;
      const spot = AGENT_STATION_SPOTS[station];
      const phase = clock + agentPhaseOffset(id);
      const behavior = resolveAgentBehavior(agent.state, phase, reduced);
      let act: AgentAct = behavior.act;
      let cues = {
        thought: behavior.thought && !moving,
        hold: behavior.hold && !moving,
        zzz: behavior.zzz && !moving,
        cheer: false,
        carry: moving,
      };
      if (!reduced && runtime.cheerStartedAt !== null) {
        const elapsed = clock - runtime.cheerStartedAt;
        if (elapsed >= 0 && elapsed < AGENT_BEHAVIOR_TIMINGS.cheerSeconds) {
          act = "cheer";
        } else {
          runtime.cheerStartedAt = null;
        }
      }
      if (act === "cheer") {
        cues = {
          thought: false,
          hold: false,
          zzz: false,
          cheer: true,
          carry: moving,
        };
      } else if (moving) {
        act = "walk";
        cues = {
          thought: false,
          hold: false,
          zzz: false,
          cheer: false,
          carry: true,
        };
      }
      const seated = station === "desk" || station === "breakroom";
      const pose = poseForAct(act, phase, seated);
      applyRig(runtime, pose, cues);
      rig.group.userData = {
        ...rig.group.userData,
        state: agent.state,
        station,
        stationLabel: spot.label,
        act,
        moving,
        thought: cues.thought,
        hold: cues.hold,
        zzz: cues.zzz,
        cheer: cues.cheer,
        carry: cues.carry,
      };
    }
  }

  return { layer, update };
}
