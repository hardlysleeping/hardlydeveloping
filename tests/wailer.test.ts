import test from "node:test";
import assert from "node:assert/strict";
import {
  wailerPostMeta,
  wailerSeedPosts,
  wailerShowsLocalFooter,
} from "../apps/game/src/lib/wailer.ts";
import { MAX_TEXT } from "../packages/core/src/dialogue.ts";
import type { DialogueStoredLine } from "../apps/game/src/lib/dialogue.ts";

function post(overrides: Partial<DialogueStoredLine> = {}): DialogueStoredLine {
  return Object.freeze({
    id: "job_11111111-1111-4111-8111-111111111111",
    speaker: "june_harbor",
    text: "Port Juniper is moving this morning.",
    afterMs: 0,
    channel: "wailer",
    name: "June Harbor",
    handle: "june_harbor",
    role: "Port Juniper regular",
    source: "provider",
    atDay: 3,
    ...overrides,
  });
}

test("wailer post meta is deterministic, labelled and well-formed", () => {
  const sample = post();
  const first = wailerPostMeta(sample, 3, 1200);
  const second = wailerPostMeta(sample, 3, 1200);
  assert.deepEqual(first, second);

  assert.equal(first.initials, first.initials.toUpperCase());
  assert.equal(first.initials, "JH");
  assert.ok(Number.isInteger(first.hue));
  assert.ok(first.hue >= 0 && first.hue < 360);

  assert.match(first.label, /^Today · \d{2}:\d{2}$/);
  const match = first.label.match(/^Today · (\d{2}):(\d{2})$/);
  assert.ok(match);
  assert.ok(Number(match[1]) >= 0 && Number(match[1]) <= 23);
  assert.ok(Number(match[2]) >= 0 && Number(match[2]) <= 59);

  const earlier = wailerPostMeta(post({ atDay: 2 }), 3, 1200);
  assert.match(earlier.label, /^Day 2 · \d{2}:\d{2}$/);
  assert.equal(earlier.hue, first.hue);

  for (const count of [first.replies, first.reposts, first.likes]) {
    assert.ok(Number.isInteger(count));
    assert.ok(count >= 0);
  }
});

test("wailer engagement counts grow monotonically with fans", () => {
  const small = wailerPostMeta(post(), 3, 50);
  const large = wailerPostMeta(post(), 3, 50000);
  assert.ok(large.replies >= small.replies);
  assert.ok(large.reposts >= small.reposts);
  assert.ok(large.likes >= small.likes);
  const none = wailerPostMeta(post(), 3, 0);
  for (const count of [none.replies, none.reposts, none.likes]) {
    assert.ok(Number.isInteger(count) && count >= 0);
  }
});

test("wailer local footer follows the newest post source", () => {
  assert.equal(wailerShowsLocalFooter([]), false);
  assert.equal(
    wailerShowsLocalFooter([post({ source: "local" }), post()]),
    true,
  );
  assert.equal(
    wailerShowsLocalFooter([
      post({ source: "provider" }),
      post({ source: "local" }),
    ]),
    false,
  );
  assert.equal(wailerShowsLocalFooter([post({ source: "provider" })]), false);
});

test("wailer seed posts are two valid local wailer lines", () => {
  assert.equal(wailerSeedPosts.length, 2);
  const ids = new Set<string>();
  for (const seed of wailerSeedPosts) {
    assert.equal(seed.channel, "wailer");
    assert.equal(seed.source, "local");
    assert.match(seed.handle, /^[a-z0-9_]{2,18}$/);
    assert.ok(seed.text.length > 0 && seed.text.length <= MAX_TEXT);
    assert.ok(seed.name.length > 0);
    assert.ok(!ids.has(seed.id));
    ids.add(seed.id);
  }
  const june = wailerSeedPosts.find((seed) => seed.name === "June Harbor");
  assert.ok(june);
  assert.equal(
    june.text,
    "Port Juniper is quiet this morning. I will share what I hear around town as the studios get going.",
  );
  assert.deepEqual(
    wailerSeedPosts.map((seed) => seed.handle),
    ["june_harbor", "theo_moss"],
  );
});

import { addresses, portButtonLabel } from "../apps/game/src/renderers/port.ts";
import {
  clearOfRoads,
  stationX,
  traffic,
} from "../apps/game/src/renderers/transit.ts";
import { properties } from "../packages/core/src/city.ts";
import { newStudio } from "../packages/core/src/studio.ts";

test("wailer landmark site is permanent, clear of roads and traffic", () => {
  const spot = addresses.find((a) => a.id === "wailer");
  assert.ok(spot);
  assert.equal(spot.x, 140);
  assert.equal(spot.y, -160);
  assert.equal(spot.height, 74);
  assert.equal(
    properties(newStudio(42)).some((p) => String(p.id) === "wailer"),
    false,
  );
  assert.equal(clearOfRoads(spot.x, spot.y, 32), true);
  assert.ok(Math.abs(spot.x - stationX) > 50);
  assert.equal(addresses.filter((a) => a.id === "wailer").length, 1);
  assert.ok(
    traffic(0).every(
      (c) => Math.max(Math.abs(c.x - spot.x), Math.abs(c.y - spot.y)) > 30,
    ),
  );
  for (let time = 0; time <= 20; time += 1) {
    for (const c of traffic(time)) {
      assert.ok(
        Math.max(Math.abs(c.x - spot.x), Math.abs(c.y - spot.y)) > 30,
        `traffic too close at ${time}s`,
      );
    }
  }
  for (const other of addresses) {
    if (other.id === "wailer") continue;
    assert.ok(
      Math.max(Math.abs(other.x - spot.x), Math.abs(other.y - spot.y)) > 50,
      `address ${other.id} too close to wailer`,
    );
  }
});

test("wailer button label names the building action", () => {
  assert.equal(
    portButtonLabel({ id: "wailer", label: "Wailer", owned: false }),
    "Wailer building — open feed",
  );
  assert.equal(
    portButtonLabel({ id: "home", label: "Studio", owned: false }),
    "Studio",
  );
  assert.equal(
    portButtonLabel({ id: "games", label: "Pixel Pier", owned: true }),
    "Pixel Pier · owned",
  );
});
