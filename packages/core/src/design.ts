import type { Category } from "./game.ts";

export const enhancements = {
  site: ["search", "budget"],
  app: ["counter", "focus"],
  game: ["streak", "accuracy"],
};
export type Design = {
  headline: string;
  feature: string;
  palette: "orchid" | "ocean" | "citrus";
};
export const colors = {
  orchid: "#723174",
  ocean: "#075967",
  citrus: "#964006",
};

export function parseDesign(raw: unknown, kind: Category): Design {
  const value = raw as Design;
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).sort().join(",") !== "feature,headline,palette" ||
    typeof value.headline !== "string" ||
    !/^[\p{L}\p{N} .,!?‘’'–-]{3,72}$/u.test(value.headline) ||
    !value.headline.trim() ||
    !enhancements[kind].includes(value.feature) ||
    typeof value.palette !== "string" ||
    !Object.hasOwn(colors, value.palette)
  )
    throw Error("Invalid product design");
  return value;
}

export const includedRevisions = 2;
export type DesignDraft = {
  direction: "A" | "B";
  id: string;
  model: string;
  design: Design;
};
export type CreativeState = {
  serial: number;
  edits: number;
  draft: DesignDraft | null;
};

export function validDraft(
  value: unknown,
  kind: Category,
): value is DesignDraft {
  const d = value as DesignDraft;
  if (
    !d ||
    typeof d !== "object" ||
    Object.keys(d).sort().join(",") !== "design,direction,id,model" ||
    (d.direction !== "A" && d.direction !== "B") ||
    typeof d.id !== "string" ||
    !/^job_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
      d.id,
    ) ||
    (d.model !== "auto" && d.model !== "deepseek-flash")
  )
    return false;
  try {
    parseDesign(d.design, kind);
    return true;
  } catch {
    return false;
  }
}

export function sameDesign(a: Design, b: Design) {
  return (
    a.feature === b.feature &&
    a.palette === b.palette &&
    a.headline === b.headline
  );
}
