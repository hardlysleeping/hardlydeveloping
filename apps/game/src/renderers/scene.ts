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

export type SceneActivity = "choosing" | "working" | "ready" | "between";

/**
 * Read-only projection a renderer receives. It contains no DOM, no renderer
 * handles, no save references and no theme: every renderer sees the same
 * immutable facts (property type, anchors, visible people, activity, ambient
 * time, day and cash).
 */
export type Scene = Readonly<{
  room: string;
  propertyTier: string;
  cashCents: number;
  day: number;
  staff: readonly StaffView[];
  visibleStaff: readonly StaffView[];
  anchors: readonly SceneAnchor[];
  activity: SceneActivity;
  activityLabel: string;
  activeProjectId: string | null;
  activeDaysLeft: number | null;
  completedCount: number;
  ambient: AmbientTime;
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
): Scene {
  if (!Number.isSafeInteger(state.day) || state.day < 1)
    throw Error("State day must be a positive safe integer");
  if (!Number.isSafeInteger(state.cents))
    throw Error("State cash must be integer cents");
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
  return Object.freeze({
    room: "Bedroom",
    propertyTier: "bedroom",
    cashCents: state.cents,
    day: state.day,
    staff: people,
    visibleStaff: visible,
    anchors: Object.freeze([...SCENE_ANCHORS]),
    activity,
    activityLabel,
    activeProjectId,
    activeDaysLeft,
    completedCount: state.completed.length,
    ambient: ambientForDay(state.day),
  });
}
