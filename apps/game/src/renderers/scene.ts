import type { Idea, State } from "../../../../packages/core/src/game.ts";

export const AMBIENT_TIMES = [
  "morning",
  "afternoon",
  "evening",
  "night",
] as const;
export type AmbientTime = (typeof AMBIENT_TIMES)[number];

export const SCENE_ANCHORS = [
  "window",
  "plant",
  "desk",
  "monitor",
  "seat",
] as const;
export type SceneAnchor = (typeof SCENE_ANCHORS)[number];

export type StaffView = Readonly<{
  id: string;
  name: string;
  role: string;
  present: boolean;
}>;

export type StaffInput = {
  id: string;
  name: string;
  role: string;
  present?: boolean;
};

export const ROOM_PROPS = [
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
export type RoomProp = (typeof ROOM_PROPS)[number];

export const AGENT_STATES = ["working", "waiting", "relaxing"] as const;
export type AgentState = (typeof AGENT_STATES)[number];
export type AgentStation =
  "desk" | "hold" | "breakroom" | "testBench" | "pinboard" | "door";

export type AgentView = Readonly<{
  id: string;
  name: string;
  role: string;
  state: AgentState;
  station: AgentStation;
}>;

export type DeliveryView = Readonly<{
  projectId: string;
  title: string;
  client: string;
}>;

export type SceneActivity = "choosing" | "working" | "ready" | "between";

export const ALLOCATION_RISKS = ["none", "low", "moderate", "high"] as const;
export type AllocationRisk = (typeof ALLOCATION_RISKS)[number];

/** Read-only production allocation facts for the active project preview. */
export type AllocationView = Readonly<{
  id: string;
  label: string;
  description: string;
  workPointsPerDay: number;
  qualityPercent: number;
  deadlineRiskLabel: AllocationRisk;
}>;

export type AllocationInput = {
  id: string;
  label: string;
  description?: string;
  workPointsPerDay: number;
  qualityPercent: number;
  deadlineRiskLabel: AllocationRisk;
};

function freezeAllocation(
  input: AllocationInput | null | undefined,
): AllocationView | null {
  if (!input) return null;
  if (
    typeof input.id !== "string" ||
    input.id.trim().length === 0 ||
    typeof input.label !== "string" ||
    input.label.trim().length === 0
  )
    throw Error("Allocation must have an id and label");
  if (
    !Number.isSafeInteger(input.workPointsPerDay) ||
    input.workPointsPerDay <= 0
  )
    throw Error("Allocation work points per day must be a positive integer");
  if (
    !Number.isSafeInteger(input.qualityPercent) ||
    input.qualityPercent < 0 ||
    input.qualityPercent > 100
  )
    throw Error("Allocation quality percent must be an integer from 0 to 100");
  if (!ALLOCATION_RISKS.includes(input.deadlineRiskLabel))
    throw Error("Allocation deadline risk must be none, low, moderate or high");
  return Object.freeze({
    id: input.id,
    label: input.label,
    description: typeof input.description === "string" ? input.description : "",
    workPointsPerDay: input.workPointsPerDay,
    qualityPercent: input.qualityPercent,
    deadlineRiskLabel: input.deadlineRiskLabel,
  });
}

export function activityAppearance(activity: SceneActivity): Readonly<{
  state: AgentState;
  station: AgentStation;
}> {
  if (activity === "working")
    return Object.freeze({ state: "working", station: "desk" });
  if (activity === "ready")
    return Object.freeze({ state: "waiting", station: "hold" });
  return Object.freeze({ state: "relaxing", station: "breakroom" });
}

/**
 * Read-only projection a renderer receives. It contains no DOM, no renderer
 * handles, no save references and no theme: every renderer sees the same
 * immutable facts (property type, anchors, visible people and agent states,
 * props, latest delivery, activity, ambient time, day mood, day and cash).
 */
export type Scene = Readonly<{
  room: string;
  propertyTier: string;
  cashCents: number;
  day: number;
  staff: readonly StaffView[];
  visibleStaff: readonly StaffView[];
  agents: readonly AgentView[];
  anchors: readonly SceneAnchor[];
  props: readonly RoomProp[];
  activity: SceneActivity;
  activityLabel: string;
  activeProjectId: string | null;
  activeDaysLeft: number | null;
  completedCount: number;
  latestDelivery: DeliveryView | null;
  ambient: AmbientTime;
  dayMood: AmbientTime;
  allocation: AllocationView | null;
}>;

export const STARTER_STAFF: readonly StaffInput[] = Object.freeze([
  Object.freeze({
    id: "stf_founder",
    name: "Avery Chen",
    role: "generalist",
    present: true,
  }),
]);

/** Deterministic ambient time derived from the day number (no wall clock). */
export function ambientForDay(day: number): AmbientTime {
  if (!Number.isSafeInteger(day) || day < 1)
    throw Error("Day must be a positive safe integer");
  return AMBIENT_TIMES[(day - 1) % AMBIENT_TIMES.length];
}

function freezeStaff(list: readonly StaffInput[]): readonly StaffView[] {
  return Object.freeze(
    list.map((person) =>
      Object.freeze({
        id: String(person.id),
        name: String(person.name),
        role: String(person.role),
        present: person.present !== false,
      }),
    ),
  );
}

export function projectScene(
  state: State,
  catalog?: ReadonlyMap<string, Idea>,
  staff: readonly StaffInput[] = STARTER_STAFF,
  allocation: AllocationInput | null = null,
  props: readonly RoomProp[] = ROOM_PROPS,
): Scene {
  if (!Number.isSafeInteger(state.day) || state.day < 1)
    throw Error("State day must be a positive safe integer");
  if (!Number.isSafeInteger(state.cents))
    throw Error("State cash must be integer cents");
  const frozenProps: RoomProp[] = [];
  for (const prop of props) {
    if (!ROOM_PROPS.includes(prop))
      throw Error(`Unknown room prop ${JSON.stringify(prop)}`);
    if (frozenProps.includes(prop))
      throw Error(`Duplicate room prop ${JSON.stringify(prop)}`);
    frozenProps.push(prop);
  }
  const people = freezeStaff(staff);
  const visible = Object.freeze(people.filter((person) => person.present));
  const active = state.active;
  let activity: SceneActivity = state.completed.length ? "between" : "choosing";
  let activityLabel = state.completed.length
    ? "Between commissions"
    : "Choosing a first commission";
  let activeProjectId: string | null = null;
  let activeDaysLeft: number | null = null;
  if (active) {
    activeProjectId = active.id;
    activeDaysLeft = Math.max(0, active.left);
    const idea = catalog?.get(active.id);
    const title = idea?.title ?? active.id;
    if (activeDaysLeft > 0) {
      activity = "working";
      activityLabel = `Working on ${title}`;
    } else {
      activity = "ready";
      activityLabel = `Ready to deliver ${title}`;
    }
  }
  const appearance = activityAppearance(activity);
  const agents = Object.freeze(
    visible.map((person) =>
      Object.freeze({
        id: person.id,
        name: person.name,
        role: person.role,
        state: appearance.state,
        station:
          person.id === "qa"
            ? ("testBench" as const)
            : person.id === "lead"
              ? ("pinboard" as const)
              : person.id === "dev"
                ? ("door" as const)
                : appearance.station,
      }),
    ),
  );
  const lastCompleted = state.completed.at(-1);
  const deliveredIdea = lastCompleted ? catalog?.get(lastCompleted) : undefined;
  const latestDelivery = lastCompleted
    ? Object.freeze({
        projectId: lastCompleted,
        title: deliveredIdea?.title ?? lastCompleted,
        client: deliveredIdea?.client ?? "",
      })
    : null;
  const ambient = ambientForDay(state.day);
  const allocationView = freezeAllocation(allocation);
  return Object.freeze({
    room: "Bedroom",
    propertyTier: "bedroom",
    cashCents: state.cents,
    day: state.day,
    staff: people,
    visibleStaff: visible,
    agents,
    anchors: Object.freeze([...SCENE_ANCHORS]),
    props: Object.freeze(frozenProps),
    activity,
    activityLabel,
    activeProjectId,
    activeDaysLeft,
    completedCount: state.completed.length,
    latestDelivery,
    ambient,
    dayMood: ambient,
    allocation: allocationView,
  });
}
