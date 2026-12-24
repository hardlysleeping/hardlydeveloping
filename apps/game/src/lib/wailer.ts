/**
 * Wailer (Port Juniper's in-world social feed) helpers.
 *
 * Everything here is deterministic and local: no AI, no randomness, no clock.
 * Deterministic display metadata (avatar hue, post time label, engagement
 * counts) and the authored seed posts keep the feed readable with no provider.
 */

import type { DialogueStoredLine } from "./dialogue.ts";

export type WailerPostMeta = Readonly<{
  initials: string;
  hue: number;
  label: string;
  replies: number;
  reposts: number;
  likes: number;
}>;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function initialsFor(post: DialogueStoredLine): string {
  const words = post.name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2
      ? `${words[0][0] ?? ""}${words[1][0] ?? ""}`
      : (words[0] ?? post.handle).slice(0, 2);
  const cleaned = letters.toUpperCase().replace(/[^A-Z]/g, "");
  return cleaned.length === 2 ? cleaned : "PJ";
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Deterministic display metadata for a Wailer post.
 *
 * `fans` (the town's audience size) scales engagement monotonically so counts
 * stay plausible as the studio grows; everything else is derived from the
 * post's handle and id.
 */
export function wailerPostMeta(
  post: DialogueStoredLine,
  currentDay: number,
  fans: number,
): WailerPostMeta {
  const hue = hashString(post.handle) % 360;
  const timeSeed = hashString(`${post.handle}:${post.id}`);
  const hour = timeSeed % 24;
  const minute = (timeSeed >>> 5) % 60;
  const dayLabel = currentDay === post.atDay ? "Today" : `Day ${post.atDay}`;
  const label = `${dayLabel} · ${pad2(hour)}:${pad2(minute)}`;
  const audience =
    typeof fans === "number" && Number.isFinite(fans)
      ? Math.max(0, Math.floor(fans))
      : 0;
  const seed = hashString(`${post.id}:${post.handle}`);
  const replies = Math.floor(audience * 0.004) + (seed % 5);
  const reposts = Math.floor(audience * 0.012) + ((seed >>> 3) % 9);
  const likes = Math.floor(audience * 0.06) + ((seed >>> 7) % 41) + 3;
  return {
    initials: initialsFor(post),
    hue,
    label,
    replies,
    reposts,
    likes,
  };
}

/** The local-mode footer shows only when the newest post is a local line. */
export function wailerShowsLocalFooter(
  posts: readonly Pick<DialogueStoredLine, "source">[],
): boolean {
  return posts.length > 0 && posts[0].source === "local";
}

/**
 * Two authored local posts so Wailer is never a blank wall when no provider
 * is connected. Newest first, matching the feed order.
 */
export const wailerSeedPosts: readonly DialogueStoredLine[] = Object.freeze([
  Object.freeze({
    id: "seed_june_harbor",
    speaker: "june_harbor",
    text: "Port Juniper is quiet this morning. I will share what I hear around town as the studios get going.",
    afterMs: 0,
    channel: "wailer",
    name: "June Harbor",
    handle: "june_harbor",
    role: "Port Juniper regular",
    source: "local",
    atDay: 1,
  }),
  Object.freeze({
    id: "seed_theo_moss",
    speaker: "theo_moss",
    text: "Kiosk coffee is on and the morning trains are running. If a studio ships something worth a look, I will say so here.",
    afterMs: 0,
    channel: "wailer",
    name: "Theo Moss",
    handle: "theo_moss",
    role: "Station kiosk owner",
    source: "local",
    atDay: 1,
  }),
]);
