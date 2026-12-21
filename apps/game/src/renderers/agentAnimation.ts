import type { AgentState } from "./scene.ts";

export type Point2 = Readonly<{ x: number; z: number }>;

export const STAGE_STATIONS = [
  "desk",
  "hold",
  "testBench",
  "pinboard",
  "door",
  "breakroom",
] as const;
export type StageStation = (typeof STAGE_STATIONS)[number];

export type StationSpot = Readonly<{
  x: number;
  z: number;
  y: number;
  yaw: number;
  label: string;
}>;

/**
 * Stage-local places an agent can stand. These are presentation anchors only;
 * simulation state never reads them and DS never writes them.
 */
export const AGENT_STATION_SPOTS: Readonly<Record<StageStation, StationSpot>> =
  Object.freeze({
    desk: Object.freeze({
      x: 1.05,
      z: 0.62,
      y: 0.3,
      yaw: 0,
      label: "Desk",
    }),
    hold: Object.freeze({
      x: 0.5,
      z: 0.82,
      y: 0,
      yaw: 0,
      label: "Hold spot",
    }),
    testBench: Object.freeze({
      x: -0.9,
      z: -0.35,
      y: 0,
      yaw: 0,
      label: "Test bench",
    }),
    pinboard: Object.freeze({
      x: -0.15,
      z: -1.35,
      y: 0,
      yaw: 0,
      label: "Pinboard & phone",
    }),
    door: Object.freeze({
      x: -1.45,
      z: -1.35,
      y: 0,
      yaw: 0,
      label: "Door",
    }),
    breakroom: Object.freeze({
      x: -0.45,
      z: 1.32,
      y: 0.14,
      yaw: Math.PI,
      label: "Break room",
    }),
  });

export const AGENT_BEHAVIOR_TIMINGS = Object.freeze({
  working: Object.freeze({
    cycle: 14,
    stretchStart: 12,
    stretchEnd: 13.4,
    thoughtPeriod: 3.2,
    thoughtOn: 1.7,
  }),
  waiting: Object.freeze({
    cycle: 12,
    slumpStart: 8,
    slumpEnd: 10.5,
    tapPeriod: 1.4,
  }),
  relaxing: Object.freeze({
    cycle: 18,
    stretchStart: 5,
    stretchEnd: 7,
    slumpStart: 7,
    slumpEnd: 10,
    sleepStart: 10,
  }),
  cheerSeconds: 1.4,
  moveSpeed: 2.4,
  minMoveSeconds: 0.45,
});

export type IdleAct =
  "typing" | "hold" | "relax" | "stretch" | "slump" | "sleep";
export type AgentAct = IdleAct | "walk" | "cheer";

export type AgentBehavior = Readonly<{
  act: IdleAct;
  thought: boolean;
  hold: boolean;
  zzz: boolean;
}>;

function mod(value: number, period: number): number {
  const out = value % period;
  return out < 0 ? out + period : out;
}

/** Deterministic per-staff phase offset so two agents never move in lockstep. */
export function agentPhaseOffset(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return (hash % 150) / 100;
}

export function resolveStageStation(value: string): StageStation {
  if ((STAGE_STATIONS as readonly string[]).includes(value))
    return value as StageStation;
  if (value === "break" || value === "breakRoom") return "breakroom";
  if (value === "test-bench" || value === "testbench") return "testBench";
  if (value === "pinboard-phone" || value === "phone") return "pinboard";
  return "desk";
}

export function stationForAgent(agent: {
  state: AgentState;
  station: string;
}): StageStation {
  const declared = String(agent.station ?? "");
  if ((STAGE_STATIONS as readonly string[]).includes(declared))
    return declared as StageStation;
  if (agent.state === "working") return "desk";
  if (agent.state === "waiting") return "hold";
  return "breakroom";
}

export function resolveAgentBehavior(
  state: AgentState,
  phase: number,
  reduced: boolean,
): AgentBehavior {
  const timings = AGENT_BEHAVIOR_TIMINGS;
  if (reduced) {
    if (state === "working")
      return Object.freeze({
        act: "typing",
        thought: true,
        hold: false,
        zzz: false,
      });
    if (state === "waiting")
      return Object.freeze({
        act: "hold",
        thought: false,
        hold: true,
        zzz: false,
      });
    return Object.freeze({
      act: "relax",
      thought: false,
      hold: false,
      zzz: false,
    });
  }
  if (state === "working") {
    const cycle = mod(phase, timings.working.cycle);
    if (
      cycle >= timings.working.stretchStart &&
      cycle < timings.working.stretchEnd
    )
      return Object.freeze({
        act: "stretch",
        thought: false,
        hold: false,
        zzz: false,
      });
    return Object.freeze({
      act: "typing",
      thought:
        mod(phase, timings.working.thoughtPeriod) < timings.working.thoughtOn,
      hold: false,
      zzz: false,
    });
  }
  if (state === "waiting") {
    const cycle = mod(phase, timings.waiting.cycle);
    if (cycle >= timings.waiting.slumpStart && cycle < timings.waiting.slumpEnd)
      return Object.freeze({
        act: "slump",
        thought: false,
        hold: true,
        zzz: false,
      });
    return Object.freeze({
      act: "hold",
      thought: false,
      hold: true,
      zzz: false,
    });
  }
  const cycle = mod(phase, timings.relaxing.cycle);
  if (cycle < timings.relaxing.stretchStart)
    return Object.freeze({
      act: "relax",
      thought: false,
      hold: false,
      zzz: false,
    });
  if (cycle < timings.relaxing.stretchEnd)
    return Object.freeze({
      act: "stretch",
      thought: false,
      hold: false,
      zzz: false,
    });
  if (cycle < timings.relaxing.slumpEnd)
    return Object.freeze({
      act: "slump",
      thought: false,
      hold: false,
      zzz: false,
    });
  return Object.freeze({
    act: "sleep",
    thought: false,
    hold: false,
    zzz: true,
  });
}

type RouteEdge = Readonly<{ to: StageStation; via?: readonly Point2[] }>;

const XY = (x: number, z: number): Point2 => Object.freeze({ x, z });

const ROUTE_GRAPH: Readonly<Record<StageStation, readonly RouteEdge[]>> =
  Object.freeze({
    desk: Object.freeze([
      Object.freeze({ to: "hold" as const }),
      Object.freeze({ via: [XY(0.1, -0.25)], to: "testBench" as const }),
      Object.freeze({ via: [XY(0.25, -0.85)], to: "pinboard" as const }),
      Object.freeze({ via: [XY(0.25, 1.05)], to: "breakroom" as const }),
    ]),
    hold: Object.freeze([
      Object.freeze({ to: "desk" as const }),
      Object.freeze({ via: [XY(0.2, 1.05)], to: "breakroom" as const }),
    ]),
    testBench: Object.freeze([
      Object.freeze({ via: [XY(0.1, -0.25)], to: "desk" as const }),
      Object.freeze({ to: "pinboard" as const }),
    ]),
    pinboard: Object.freeze([
      Object.freeze({ to: "testBench" as const }),
      Object.freeze({ to: "door" as const }),
      Object.freeze({ via: [XY(0.25, -0.85)], to: "desk" as const }),
      Object.freeze({ via: [XY(-0.55, 0.1)], to: "breakroom" as const }),
    ]),
    door: Object.freeze([Object.freeze({ to: "pinboard" as const })]),
    breakroom: Object.freeze([
      Object.freeze({ via: [XY(0.25, 1.05)], to: "desk" as const }),
      Object.freeze({ via: [XY(0.2, 1.05)], to: "hold" as const }),
      Object.freeze({ via: [XY(-0.55, 0.1)], to: "pinboard" as const }),
    ]),
  });

/** Shortest walk route between two stage stations, including corner waypoints. */
export function agentRouteBetween(
  from: StageStation,
  to: StageStation,
): readonly Point2[] {
  const start = AGENT_STATION_SPOTS[from];
  const end = AGENT_STATION_SPOTS[to];
  const startPoint = XY(start.x, start.z);
  if (from === to) return Object.freeze([startPoint]);
  type Trail = { from: StageStation; via: readonly Point2[] };
  const trails = new Map<StageStation, Trail>();
  const seen = new Set<StageStation>([from]);
  const queue: StageStation[] = [from];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === to) break;
    for (const edge of ROUTE_GRAPH[current]) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      trails.set(edge.to, {
        from: current,
        via: edge.via ?? Object.freeze([]),
      });
      queue.push(edge.to);
    }
  }
  if (!trails.has(to)) return Object.freeze([startPoint, XY(end.x, end.z)]);
  const hops: Array<{ station: StageStation; via: readonly Point2[] }> = [];
  let cursor = to;
  while (cursor !== from) {
    const trail = trails.get(cursor)!;
    hops.push({ station: cursor, via: trail.via });
    cursor = trail.from;
  }
  hops.reverse();
  const points: Point2[] = [startPoint];
  for (const hop of hops) {
    for (const waypoint of hop.via) points.push(waypoint);
    const spot = AGENT_STATION_SPOTS[hop.station];
    points.push(XY(spot.x, spot.z));
  }
  return Object.freeze(points);
}
