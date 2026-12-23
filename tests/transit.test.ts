import assert from "node:assert/strict";
import test from "node:test";
import { addresses, labelShift } from "../apps/game/src/renderers/port.ts";
import {
  express,
  roads,
  traffic,
  trainAt,
  stopY,
  stationX,
} from "../apps/game/src/renderers/transit.ts";

test("Edge building labels slide inside a narrow map, not off-screen anchors", () => {
  assert.equal(labelShift(28, 390, 62, 6), 40);
  assert.equal(labelShift(362, 390, 62, 6), -40);
  assert.equal(labelShift(195, 390, 62, 6), 0);
  assert.equal(labelShift(-40, 390, 62, 6), 0);
  assert.equal(labelShift(430, 390, 62, 6), 0);
  assert.equal(labelShift(80, 120, 62, 6), 0);
});

test("City access roads and ramps meet another street or continue out of town", () => {
  for (const road of roads) {
    for (const end of [0, road.total]) {
      const { x, y } = road.at(end);
      if (Math.abs(x) > 1000 || Math.abs(y) > 1000) continue;
      const joins = roads.some((other) => {
        if (road === other) return false;
        for (let d = 0; d <= other.total; d += 2) {
          const p = other.at(d);
          if (Math.hypot(p.x - x, p.y - y) < (other === express ? 26 : 10))
            return true;
        }
        return false;
      });
      assert.ok(joins, road.name + " has a disconnected end");
    }
  }
});

test("Highway bends around the studio and traffic stays outside business footprints", () => {
  const buildings = addresses.filter((s) => s.id !== "station");
  const { dx, dy } = express.at(express.total / 2);
  assert.ok(dx > 0 && dy < 0);
  for (let t = 0; t < 100; t += 0.5) {
    for (const car of traffic(t)) {
      assert.ok(Math.abs(Math.hypot(car.dx, car.dy) - 1) < 1e-8);
      for (const site of buildings) {
        const clearance = Math.max(
          Math.abs(site.x - car.x),
          Math.abs(site.y - car.y),
        );
        assert.ok(clearance > 32, site.id + " intersects a road user");
      }
    }
  }
});

test("The two trains brake, board at Juniper and depart in opposite directions", () => {
  const station = addresses.find((s) => s.id === "station")!;
  assert.equal(station.x, stationX);
  assert.equal(station.y, stopY);
  for (const dir of [1, -1] as const) {
    const arrival = dir === 1 ? 5 : 20;
    const at = (t: number) => trainAt(arrival + t, dir);
    assert.ok(Math.abs(at(-2).y - stopY) > Math.abs(at(-1).y - stopY) * 3);
    assert.equal(at(-1).phase, "Arriving");
    assert.equal(at(0).doors, 0);
    assert.equal(at(3).phase, "Boarding");
    assert.equal(at(3).doors, 1);
    for (let t = 0; t < 6; t += 0.1) assert.equal(at(t).y, stopY);
    assert.equal(at(6).doors, 0);
    assert.equal(at(7).phase, "Departing");
    assert.equal(Math.sign(at(7).y - stopY), dir);
    assert.deepEqual(at(3), at(33));
  }
});
