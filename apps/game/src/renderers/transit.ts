// Coordinates are on the ground plane, in the same units as the property survey.
export type Point = [number, number];
export const project = (x: number, y: number, z = 0): Point => [
  x - y,
  (x + y) / 2 - z,
];
const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Round the bends once. Lane paint, sidewalks, cars and curbside walkers
// then all use distance along the same polyline, including at the ramps.
function route(
  name: string,
  kind: "highway" | "street" | "ramp" | "lane",
  radius: number,
  ...nodes: Point[]
) {
  const points = [nodes[0]];
  for (let i = 1; i < nodes.length - 1; i++) {
    const a = nodes[i - 1],
      b = nodes[i],
      d = nodes[i + 1];
    const r = Math.min(radius, length(a, b) * 0.48, length(b, d) * 0.48);
    const start = mix(b, a, r / length(a, b)),
      end = mix(b, d, r / length(b, d));
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      points.push(mix(mix(start, b, t), mix(b, end, t), t));
    }
  }
  points.push(nodes.at(-1)!);
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(distances[i - 1] + length(points[i - 1], points[i]));
  const total = distances.at(-1)!;
  function at(distance: number, offset = 0) {
    const n = Math.max(0, Math.min(distance, total));
    let i = 1;
    while (i < points.length - 1 && distances[i] < n) i++;
    const a = points[i - 1],
      b = points[i],
      gap = distances[i] - distances[i - 1];
    const [x, y] = mix(a, b, (n - distances[i - 1]) / gap);
    const dx = (b[0] - a[0]) / gap,
      dy = (b[1] - a[1]) / gap;
    return { x: x - dy * offset, y: y + dx * offset, dx, dy };
  }
  return { name, kind, points, total, at };
}

// The coast expressway connects the two bridges. The old town and marina
// each have a slower loop and their own connections to the through lanes.
export const express = route(
  "Coast Express",
  "highway",
  113,
  [-121, 1290],
  [-121, -85],
  [1290, -85],
);
const oldTown = route(
  "Old Town",
  "street",
  82,
  [-336, -1280],
  [-336, 294],
  [-121, 294],
);
const ridge = route(
  "Ridge Avenue",
  "street",
  94,
  [-1280, -315],
  [295, -315],
  [295, -85],
);
const campus = route(
  "Campus Drive",
  "street",
  49,
  [295, -85],
  [295, 80],
  [239, 145],
  [239, 243],
  [202, 267],
  [-38, 267],
  [-76, 238],
  [-76, 108],
);
const garden = route(
  "Garden Street",
  "lane",
  47,
  [-336, -72],
  [-119, -72],
  [-119, -315],
);
const wharf = route(
  "Wharf Street",
  "street",
  61,
  [-336, 108],
  [-193, 108],
  [-121, 108],
);
const tram = route("Station Road", "street", 38, [87, -315], [87, 267]);
const market = route(
  "Market Street",
  "lane",
  44,
  [-76, 108],
  [167, 108],
  [240, 77],
  [256, 77],
  [264, 61],
  [278, 58],
  [295, 77],
);
const streets = [
  oldTown,
  ridge,
  campus,
  garden,
  wharf,
  tram,
  market,
  route(
    "Foundry Road",
    "street",
    85,
    [-690, 286],
    [-690, -597],
    [284, -597],
    [295, -233],
  ),
  route(
    "Museum Lane",
    "lane",
    49,
    [-690, 286],
    [-479, 286],
    [-479, 132],
    [-336, 108],
  ),
  route("Cedar Street", "lane", 54, [-690, -87], [-515, -87], [-515, -315]),
  route(
    "Mill Lane",
    "lane",
    66,
    [-492, -597],
    [-492, -431],
    [-158, -431],
    [-158, -315],
  ),
  route("Botanical Way", "lane", 50, [-336, -744], [87, -744], [87, -315]),
  route("Beach Road", "lane", 73, [-690, 56], [-693, 191], [-479, 191]),
  route(
    "Pier Road",
    "lane",
    45,
    [-121, 603],
    [27, 603],
    [27, 528],
    [-121, 528],
  ),
  route(
    "Coastal Road",
    "lane",
    45,
    [562, -85],
    [562, 14],
    [715, 14],
    [715, -85],
  ),
];
const ramps = [
  route("West exit", "ramp", 48, [-142, 207], [-151, 108], [-219, 108]),
  route("Studio exit", "ramp", 40, [-100, 29], [-76, 96], [-76, 164]),
  route("East exit", "ramp", 52, [193, -106], [87, -115], [87, -203]),
  route("Market exit", "ramp", 44, [154, -65], [272, -52], [295, 29]),
  route(
    "North entry",
    "ramp",
    48,
    [-119, -159],
    [-115, -84],
    [-151, -34],
    [-142, 54],
  ),
];
export const roads = [...streets, ...ramps, express];
export function clearOfRoads(x: number, y: number, margin: number) {
  return roads.every((road) => {
    const limit =
      margin +
      (road.kind === "highway" ? 27 : road.kind === "street" ? 17 : 11);
    return road.points.slice(1).every(([u, v], i) => {
      const [a, b] = road.points[i],
        dx = u - a,
        dy = v - b;
      const t = Math.min(
        1,
        Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)),
      );
      return Math.hypot(x - a - t * dx, y - b - t * dy) > limit;
    });
  });
}

export function drawRoads(c: CanvasRenderingContext2D) {
  c.save();
  c.transform(1, 0.5, -1, 0.5, 0, 0);
  c.lineJoin = "round";
  function stripe(
    road: typeof express,
    w: number,
    color: string,
    dash: number[] = [],
    offset = 0,
  ) {
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    if (!offset) for (const [x, y] of road.points) c.lineTo(x, y);
    else
      for (let n = 0; n <= road.total; n += 4) {
        const { x, y } = road.at(n, offset);
        c.lineTo(x, y);
      }
    c.stroke();
  }
  const local = streets.concat(ramps);
  for (const r of local)
    stripe(
      r,
      r.kind === "street" ? 36 : r.kind === "lane" ? 25 : 19,
      "#f7dcab",
    );
  for (const r of local)
    stripe(
      r,
      r.kind === "street" ? 26 : r.kind === "lane" ? 17 : 14,
      r.kind === "lane" ? "#98928d" : "#737d90",
    );
  for (const r of streets)
    if (r.kind === "street") stripe(r, 1.25, "#fff1cb", [10, 9]);
  for (const [x, y] of [
    [-336, -315],
    [-336, 108],
    [-336, -72],
    [-119, -315],
    [87, -315],
    [87, 108],
    [87, 267],
    [-76, 108],
    [295, 77],
  ]) {
    c.fillStyle = "#757e90";
    c.fillRect(x - 13, y - 13, 26, 26);
    c.fillStyle = "#fff6cd";
    for (let i = -9; i <= 9; i += 4)
      for (const a of [-15, 11]) {
        c.fillRect(x + i, y + a, 2, 4);
        c.fillRect(x + a, y + i, 4, 2);
      }
  }
  stripe(express, 57, "#414d68");
  stripe(express, 54, "#efc588");
  stripe(express, 50, "#555f75");
  stripe(express, 46, "#f5ebd5");
  stripe(express, 44, "#545d73");
  for (const offset of [-12, 12])
    stripe(express, 1.2, "#eff2ed", [11, 8], offset);
  stripe(express, 5, "#edb459");
  stripe(express, 3, "#556456");
  for (const ramp of ramps) {
    c.fillStyle = "#545d73";
    const { x, y } = ramp.at(ramp.name === "North entry" ? ramp.total : 0);
    c.beginPath();
    c.arc(x, y, 7, 0, Math.PI * 2);
    c.fill();
  }
  c.setLineDash([]);
  c.fillStyle = "#eed59d";
  c.fillRect(85, -299, 4, 550);
  // The smaller road crosses on a short flyover, with the railway one level above.
  for (const [y, w, color] of [
    [-141, 38, "#27345055"],
    [-147, 34, "#3d4662"],
    [-146, 30, "#ffdfa2"],
    [-145, 26, "#79869a"],
  ] as const) {
    c.fillStyle = color;
    c.fillRect(87 - w / 2, y, w, 114);
  }
  c.fillStyle = "#f9f3cd";
  for (let i = -139; i < -36; i += 17) c.fillRect(86, i, 2, 9);
  // Roundabout next to the waterfront and link roads on the opposite banks.
  for (const [r, color] of [
    [25, "#f6daaa"],
    [21, "#767c8b"],
    [10, "#ffe3ad"],
    [8, "#72a864"],
  ] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(276, 77, r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

export type Transit = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  index: number;
  bus: boolean;
  walker: boolean;
  fast: boolean;
};
export function traffic(seconds: number) {
  const result: Transit[] = [];
  for (const [n, r] of roads.entries()) {
    const fast = r.kind === "highway",
      ramp = r.kind === "ramp";
    const count = fast ? 38 : ramp ? 1 : Math.ceil(r.total / 126);
    for (let j = 0; j < count; j++) {
      const index = n * 7 + j,
        dir = ramp ? 1 : j % 2 ? 1 : -1;
      const speed = fast
        ? j % 4 < 2
          ? 67
          : 52
        : ramp
          ? 26
          : r.kind === "lane"
            ? 16
            : 23;
      const phase =
        (seconds * speed + (j * r.total) / count + 57 * n) % r.total;
      const point = r.at(
        dir > 0 ? phase : r.total - phase,
        dir *
          (fast ? (j % 4 < 2 ? 7 : 17) : ramp ? 0 : r.kind === "lane" ? 4 : 6),
      );
      // Keep the surface traffic below the Station Road overpass.
      if (fast && Math.abs(point.x - 87) < 20) continue;
      result.push({
        ...point,
        index,
        walker: false,
        bus: !ramp && r.kind !== "lane" && index % 7 === 0,
        fast,
      });
    }
    if (fast || ramp) continue;
    for (let j = 0; j < Math.ceil(r.total / 90); j++) {
      const index = 11 * n + j,
        dir = index % 2 ? 1 : -1;
      const dist = (seconds * (5 + (index % 4)) + j * 89 + n * 97) % r.total;
      const point = r.at(
        dir > 0 ? dist : r.total - dist,
        dir * (r.kind === "street" ? 15 : 11),
      );
      result.push({ ...point, index, bus: false, walker: true, fast: false });
    }
  }
  return result;
}

// One train runs in each direction. A full cycle includes braking, a
// six-second platform stop, acceleration and travel beyond the visible map.
export const stationX = 87;
export const stopY = 12;
export function trainAt(seconds: number, direction: 1 | -1) {
  const time = (seconds + (direction === 1 ? 4 : 19)) % 30;
  const delta = time < 9 ? time - 9 : time > 15 ? time - 15 : 0;
  const a = Math.abs(delta);
  const distance = a < 4 ? 6 * a * a : 96 + (a - 4) * 48;
  const doors = Math.min(
    1,
    Math.max(0, Math.min(time - 9.35, 14.65 - time) * 2),
  );
  return {
    y: stopY + direction * Math.sign(delta) * distance,
    phase: delta === 0 ? "Boarding" : delta < 0 ? "Arriving" : "Departing",
    doors,
    direction,
    time,
  };
}
