import {
  project,
  drawRoads,
  clearOfRoads,
  traffic,
  trainAt,
  stationX,
  stopY,
  type Point,
} from "./transit.ts";
import type { Blueprint } from "../../../../packages/core/src/city.ts";
import { ambientForDay } from "./scene.ts";

// Buildings, street traffic and their input targets share one ground plane.
// The two ground axes run down the two diagonals of the screen.
export const addresses = [
  { id: "home", x: -23, y: 12, height: 62 },
  { id: "games", x: -212, y: 16, height: 91 },
  { id: "health", x: 16, y: -198, height: 96 },
  { id: "it", x: -184, y: -222, height: 132 },
  { id: "social", x: 2, y: 189, height: 82 },
  { id: "education", x: 165, y: 184, height: 77 },
  { id: "retail", x: 203, y: 4, height: 52 },
  { id: "north", x: -229, y: 174, height: 30 },
  { id: "south", x: 222, y: -188, height: 30 },
  { id: "station", x: stationX, y: stopY, height: 79 },
  { id: "arcade", x: -48, y: 350, height: 69 },
  { id: "wailer", x: 140, y: -160, height: 74 },
];
export type Site = (typeof addresses)[number] & {
  label: string;
  change: number;
  activity?: string;
  owned: boolean;
  plan?: Blueprint;
  progress?: number;
  demand?: number;
  rising?: boolean;
};
export function portButtonLabel(
  site: Pick<Site, "id" | "label" | "owned">,
): string {
  if (site.id === "wailer") return "Wailer building — open feed";
  return site.label + (site.owned ? " · owned" : "");
}
export const finishes = {
  mint: "#59cea9",
  sky: "#7ebaf8",
  gold: "#ffc15c",
  berry: "#f48eb5",
};
export type Camera = { x: number; y: number; scale: number };

// On narrow maps a label centred on an edge building would be clipped by the
// viewport. Slide the bubble inward while its building is still on screen.
export function labelShift(
  x: number,
  width: number,
  half: number,
  edge: number,
) {
  if (x < 0 || x > width || width < 2 * (half + edge)) return 0;
  return Math.max(edge + half - x, 0) + Math.min(width - edge - half - x, 0);
}
const tau = Math.PI * 2;
const ink = "#343457",
  cream = "#fff1cc",
  teal = "#215872";
const pink = "#ff786d";
const colors = [pink, "#ffc65d", "#68d3ba", "#9b94d9", "#f1e8c6", "#5b9bd2"];
function tint(color: string, factor: number) {
  const c = parseInt(color.slice(1), 16);
  return (
    "rgb(" +
    [c >> 16, (c >> 8) & 255, c & 255]
      .map((n, i) => Math.round(n * factor + (1 - factor) * [27, 41, 91][i]))
      .join(",") +
    ")"
  );
}
function pens(c: CanvasRenderingContext2D) {
  function path(points: Point[]) {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
  }
  function line(color: string, w: number, ...p: Point[]) {
    path(p);
    c.lineWidth = w;
    c.strokeStyle = color;
    c.stroke();
  }
  function poly(color: string, ...p: Point[]) {
    path(p);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function dot(x: number, y: number, r: number, color: string, h = r) {
    c.beginPath();
    c.ellipse(x, y, r, h, 0, 0, tau);
    c.fillStyle = color;
    c.fill();
  }
  function rect(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function ground(
    x: number,
    y: number,
    w: number,
    d: number,
    color: string,
    z = 0,
  ) {
    poly(
      color,
      project(x, y, z),
      project(x + w, y, z),
      project(x + w, y + d, z),
      project(x, y + d, z),
    );
  }
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    color: string,
    top = cream,
    side = tint(color, 0.63),
  ) {
    const a = project(x, y + d, z),
      b = project(x + w, y + d, z),
      f = project(x + w, y, z);
    const l = project(x, y + d, z + h),
      r = project(x + w, y + d, z + h),
      s = project(x + w, y, z + h);
    poly(color, a, b, r, l);
    poly(side, b, f, s, r);
    ground(x, y, w, d, top, z + h);
  }
  function tree(x: number, y: number, r: number, kind = 0) {
    dot(x + 4, y, r * 1.25, "#2644703d", r * 0.49);
    rect(x - 1.6, y - r * 1.4, 3.2, r * 1.4, "#82574b");
    const [shadow, mid, high] = [
      ["#287461", "#50a95c", "#a2d85d"],
      ["#23645b", "#30916a", "#61bd76"],
      ["#ae5469", "#f38479", "#ffb17a"],
      ["#438258", "#84bc54", "#d2dc64"],
    ][kind];
    for (const [dx, dy, s] of [
      [0, -1.42, 1],
      [-0.48, -1.3, 0.58],
      [0.52, -1.36, 0.62],
      [-0.1, -2, 0.63],
    ]) {
      dot(x + r * dx, y + r * dy, r * s, shadow);
      dot(x + r * (dx - 0.12), y + r * (dy - 0.2), r * s * 0.89, mid);
    }
    dot(x - r * 0.34, y - r * 2.28, r * 0.48, high);
    dot(x - r * 0.77, y - r * 1.87, r * 0.22, high);
  }
  return { line, poly, rect, dot, ground, box, tree };
}

function landscape(c: CanvasRenderingContext2D) {
  const { rect, ground, poly, line, box, dot } = pens(c);
  const sea = c.createLinearGradient(0, -440, 0, 560);
  sea.addColorStop(0, "#8edbd7");
  sea.addColorStop(0.55, "#47bccc");
  sea.addColorStop(1, "#298eb7");
  c.fillStyle = sea;
  c.fillRect(-1000, -900, 2000, 1800);
  let seed = 123;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4900; i++) {
    const x = rand() * 2000 - 1000,
      y = rand() * 1800 - 900;
    rect(x, y, 3 + rand() * 20, 1.5, rand() < 0.5 ? "#cbfff458" : "#1c79a440");
  }
  // Sea wall, stepped beach and a second bank beyond the shipping channel.
  const bank: Point[] = [
    [-975, -975],
    [346, -975],
    [346, 71],
    [307, 110],
    [307, 134],
    [270, 171],
    [270, 237],
    [224, 283],
    [99, 283],
    [65, 317],
    [-975, 317],
  ];
  for (const [y, color] of [
    [38, "#72ddd3"],
    [29, "#acf1d2"],
    [24, "#327fa0"],
    [19, "#446784"],
    [12, "#b68a73"],
    [6, "#ffe3a6"],
    [0, "#94cb71"],
  ] as const)
    poly(color, ...bank.map(([a, b]) => project(a, b, -y)));
  for (const [a, b] of [
    [490, -940],
    [-940, 486],
  ]) {
    box(
      a,
      b,
      -20,
      a > 0 ? 360 : 1050,
      b > 0 ? 385 : 1000,
      20,
      "#75878a",
      "#87bf77",
    );
  }
  for (let i = 0; i < 1200; i++) {
    let x = rand() * 965 - 722,
      y = rand() * 900 - 650;
    ground(x, y, rand() * 6 + 1, rand() * 5 + 1, i % 2 ? "#a7d571" : "#80bf6b");
  }
  // A raised waterfront boulevard links both banks.
  for (const [a, cross] of [
    [-121, false],
    [-85, true],
  ] as const) {
    for (let j = 300; j < 535; j += 43) {
      const [x, y] = cross ? [j, a] : [a, j];
      box(x - 8, y - 8, -21, 16, 16, 23, "#a4988b");
    }
    if (cross) box(334, a - 29, -6, 215, 58, 6, "#b66a50");
    else box(a - 29, 313, -6, 58, 236, 6, "#b66a50");
  }
  // Wooden boardwalk and fishing piers.
  for (const [x, y, w, d] of [
    [-91, 305, 113, 107],
    [18, 314, 32, 91],
    [126, 281, 24, 79],
    [259, 192, 107, 22],
    [269, 232, 70, 14],
  ]) {
    for (let k = 0; k < w; k += 14)
      box(x + k, y + d - 3, -21, 5, 5, 23, "#704c51");
    box(x, y, -6, w, d, 6, "#8f604b", "#e5ac70");
    for (let j = 2; j < d; j += 6) ground(x, y + j, w, 1, "#b97953");
    for (let j = 6; j < w; j += 19)
      box(x + j, y + d - 4, 0, 3, 3, 5, "#916454");
  }
  // Waterfront park, playfield, paths through residential blocks.
  for (const [x, y, w, d] of [
    [-310, -159, 162, 10],
    [54, -62, 10, 146],
    [-87, 39, 141, 12],
    [142, 48, 119, 13],
    [-307, 222, 157, 11],
    [230, 119, 12, 136],
    [-92, 252, 140, 10],
    [-87, -242, 109, 12],
    [-290, -44, 7, 116],
  ])
    ground(x, y, w, d, "#efd29e");
  ground(109, -275, 67, 96, cream);
  ground(111, -273, 63, 92, "#64b88b");
  ground(110, -228, 65, 2, cream);
  dot(370, -42, 13, cream, 6.5);
  dot(370, -42, 11, "#64b88b", 5);
  for (const y of [-274, -193]) {
    ground(126, y, 34, 13, cream);
    ground(128, y + 1, 30, 11, "#64b88b");
  }
  for (const [x, y] of [
    [-49, -202],
    [253, 38],
    [-256, 251],
  ]) {
    const [u, v] = project(x, y);
    dot(u, v, 29, "#eed2a3", 15);
    dot(u, v - 2, 21, "#c0937b", 11);
    dot(u, v - 5, 22, cream, 11);
    dot(u, v - 5, 18, "#52c6d6", 9);
    dot(u, v - 8, 7, cream, 4);
    line(
      "#e4ffff",
      2,
      [u - 9, v - 6],
      [u - 7, v - 14],
      [u, v - 18],
      [u + 7, v - 14],
      [u + 9, v - 6],
    );
  }

  drawRoads(c);
}

// Facades are drawn on the two upright planes, including the signs and shop windows.
function architecture(c: CanvasRenderingContext2D, night: boolean) {
  const { box, ground, poly, rect, line, dot, tree } = pens(c);
  function facing(
    x: number,
    y: number,
    z: number,
    right: boolean,
    draw: () => void,
  ) {
    const [u, v] = project(x, y, z);
    c.save();
    c.transform(1, right ? -0.5 : 0.5, 0, 1, u, v);
    draw();
    c.restore();
  }
  function windows(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    lit: boolean,
    glass = false,
  ) {
    for (const right of [false, true]) {
      const length = right ? d : w;
      facing(right ? x + w : x, y + d, z + h, right, () => {
        const count = Math.max(1, Math.floor(length / 12)),
          space = (length - 5) / count;
        for (let i = 0; i < count; i++) {
          const a = 3 + i * space,
            b = glass ? 1 : 3;
          rect(a, 2, space - b, h - 3, right ? "#253858" : "#365074");
          const light = lit || (night && (i * 31 + z) % 5 < 3);
          rect(
            a + 1,
            4,
            space - b - 1,
            h - 6,
            light ? "#ffcb68" : right ? "#4181a1" : "#68b2c4",
          );
          rect(a + 1, 4, space - b - 1, 2, light ? "#fff6b5" : "#b9e7e0");
          rect(a, h - 2, space - b + 1, 1.5, "#fff5dc");
        }
      });
    }
  }
  function building(
    x: number,
    y: number,
    w: number,
    d: number,
    n: number,
    paint: string,
    lit = false,
    glass = false,
  ) {
    const h = n * 14;
    box(x, y, 0, w, d, h, paint);
    for (let j = 0; j < n; j++) windows(x, y, j * 14, w, d, 14, lit, glass);
    box(x - 2, y - 2, h, w + 4, d + 4, 4, tint(paint, 0.65));
    ground(x + 2, y + 2, w - 4, d - 4, "#dbbda0", h + 4);
    ground(x + 4, y + 4, w - 8, d - 8, "#f3dcb8", h + 4);
    if (w > 27) {
      box(x + w * 0.32, y + d, 0, 14, 2, 14, ink);
      box(x + w * 0.32 + 1, y + d + 2, 0, 11, 1, 12, lit ? "#ffda76" : teal);
      box(x + w * 0.32 - 3, y + d - 1, 14, 21, 9, 2, tint(paint, 0.6), cream);
    }
    return h + 4;
  }
  function pitched(
    x: number,
    y: number,
    w: number,
    d: number,
    h: number,
    r: number,
    color: string,
  ) {
    const near = project(x - 3, y + d + 3, h),
      tip = project(x + w / 2, y + d + 3, h + r),
      far = project(x + w + 3, y + d + 3, h);
    poly(cream, near, tip, far);
    poly(
      tint(color, 0.79),
      tip,
      far,
      project(x + w + 3, y - 3, h),
      project(x + w / 2, y - 3, h + r),
    );
    line(tint(color, 0.52), 3, near, tip, far, project(x + w + 3, y - 3, h));
    line(color, 3, tip, project(x + w / 2, y - 3, h + r));
    const [u, v] = project(x + w / 2, y + d + 3, h + r * 0.42);
    dot(u, v, r * 0.21, ink);
    dot(u, v, r * 0.12, "#ffdb78");
  }
  function sign(
    x: number,
    y: number,
    z: number,
    w: number,
    text: string,
    bg: string,
    fg = cream,
  ) {
    facing(x, y, z, false, () => {
      rect(0, 0, w, 15, ink);
      rect(1, 1, w - 2, 12, bg);
      c.fillStyle = fg;
      c.textAlign = "center";
      c.font = "900 10px sans-serif";
      c.fillText(text, w / 2, 11, w - 4);
    });
  }
  function mast(x: number, y: number, z: number, h: number) {
    const [u, v] = project(x, y, z);
    rect(u - 1, v - h, 2, h, ink);
    rect(u, v - h, 1, h, cream);
    dot(u, v - h, 2.7, pink);
  }
  function unit(x: number, y: number, z: number) {
    box(x, y, z, 12, 10, 6, "#ada098", "#f9eacf");
    const [u, v] = project(x + 6, y + 5, z + 6);
    dot(u, v, 6, "#766f76", 3);
    dot(u, v, 2, "#dcc6ac", 1);
  }
  function apartment(
    w: number,
    d: number,
    n: number,
    color: string,
    house: boolean,
  ) {
    const x = -w / 2,
      y = -d / 2;
    ground(x + 6, y - 8, w + n * 4, d + 5, "#24456930");
    const h = building(x, y, w, d, n, color);
    if (house) pitched(x, y, w, d, h, 14, n % 2 ? "#b9534d" : "#477996");
    else {
      unit(x + 5, y + 6, h);
      if (n > 4) {
        box(x + 13, y + 5, h, 13, 14, 7, "#c29a84");
        mast(x + 19, y + 10, h + 7, 15);
      }
    }
  }
  function landmark(site: Site, selected: boolean, hover: boolean) {
    const { id, owned, plan } = site;
    const lit = owned || id === "home";
    const lot = (id === "north" || id === "south") && !plan;
    if (id === "station") return;
    if (id === "wailer") {
      ground(-53, -50, 106, 100, "#3c9188");
      ground(-50, -47, 100, 94, "#9bded2");
      ground(-46, -44, 92, 86, "#d9f4ea");
      if (selected || hover) {
        const p: Point[] = [
          [-108, 0],
          [0, -54],
          [108, 0],
          [0, 54],
          [-108, 0],
        ];
        line(ink, 7, ...p);
        line(selected ? "#ffdf4b" : "#fffbee", 4, ...p);
      }
      box(-30, 8, 0, 6, 8, 26, "#155f5b", "#56c4b7");
      box(24, 8, 0, 6, 8, 26, "#155f5b", "#56c4b7");
      box(-39, 2, 22, 78, 14, 4, "#0f5350", "#7fd9cc");
      box(-36, 4, 25, 72, 10, 42, "#1c7f78", "#bdf0e4");
      facing(-33, 14, 63, false, () => {
        c.fillStyle = "#0c3f3d";
        c.fillRect(0, 0, 66, 40);
        c.fillStyle = "#2fa79b";
        c.fillRect(2, 2, 62, 36);
        c.beginPath();
        c.ellipse(25, 16, 17, 8.5, 0, 0, tau);
        c.fillStyle = "#fdf3cf";
        c.fill();
        c.beginPath();
        c.moveTo(39, 16);
        c.lineTo(52, 7);
        c.lineTo(49, 16);
        c.lineTo(52, 25);
        c.closePath();
        c.fill();
        dot(14, 14, 1.8, "#0d4744");
        c.strokeStyle = "#f4fffb";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(21, 7);
        c.quadraticCurveTo(18, 0, 13, -2);
        c.moveTo(25, 7);
        c.quadraticCurveTo(28, 0, 34, -1);
        c.stroke();
        c.fillStyle = "#fff6dc";
        c.textAlign = "center";
        c.font = "900 9px sans-serif";
        c.fillText("WAILER", 33, 35, 58);
      });
      return;
    }
    if (id !== "arcade") {
      ground(-53, -50, 106, 100, "#52865b");
      ground(-53, -53, 106, 100, lot ? "#c8b679" : lit ? "#ffcb51" : "#f8d491");
      ground(-50, -50, 100, 94, lot ? "#caa56f" : "#f5e4bd");
      ground(-45, -45, 90, 85, lot ? "#dfbd81" : "#d4b597");
    }
    if (selected || hover) {
      const p: Point[] = [
        [-108, 0],
        [0, -54],
        [108, 0],
        [0, 54],
        [-108, 0],
      ];
      line(ink, 7, ...p);
      line(selected ? "#ffdf4b" : "#fffbee", 4, ...p);
    }
    if (lot) {
      for (const j of [-48, 47])
        for (const k of [-45, 45]) {
          box(j, k, 0, 4, 4, 10, "#935a41");
          box(j, k, 8, 4, 4, 3, cream);
        }
      for (let i = -40; i < 45; i += 16)
        for (const k of [-44, 44]) {
          ground(i, k, 10, 2, cream);
          ground(k, i, 2, 10, cream);
        }
      for (let i = 0; i < 7; i++)
        box(-37 + i * 5, -32, 0, 4, 24, 4, "#b46a40", "#f4b555");
      for (const x of [-22, 18]) box(x, 12, 0, 4, 4, 22, "#895138");
      box(-25, 12, 16, 48, 4, 18, "#ffb542");
      sign(-24, 17, 33, 46, "SALE", ink);
      return;
    }
    ground(-39, -48, 93, 79, "#3f365849");
    if (plan) {
      const h = building(
        -34,
        -32,
        68,
        64,
        plan.floors + 1,
        finishes[plan.color],
        lit,
        true,
      );
      if (plan.roof === "garden") {
        ground(-31, -28, 62, 56, "#72bc69", h);
        for (const x of [-26, -9, 7, 24]) tree(x, -h, 9, 1);
      } else if (plan.roof === "dome") {
        dot(0, -h, 31, "#4680ab", 15);
        c.beginPath();
        c.arc(0, -h, 30, Math.PI, 0);
        c.fillStyle = finishes[plan.color];
        c.fill();
        dot(-10, -h - 15, 8, "#fcffff9c", 5);
      } else {
        poly(
          finishes[plan.color],
          [-24, -h],
          [0, -h - 49],
          [24, -h],
          [0, -h + 10],
        );
        poly("#48517b", [0, -h + 10], [0, -h - 49], [24, -h]);
        mast(0, 0, h + 49, 9);
      }
      sign(-31, 34, h - 3, 60, plan.name.toUpperCase(), ink);
    } else if (id === "home") {
      building(-28, -25, 56, 50, 2, "#f6b875", true);
      pitched(-29, -26, 58, 52, 32, 25, "#e86746");
      box(9, -20, 41, 8, 10, 16, "#bf5e51");
      box(8, -21, 56, 10, 12, 3, "#8d5153");
      for (const i of [-1, 1]) tree(62 * i, 10, 11);
      ground(-16, 31, 20, 14, cream);
      for (let i = 0; i < 7; i++) box(-45 + i * 5, 38, 0, 3, 2, 7, cream);
    } else if (id === "games" || id === "arcade") {
      const arcade = id === "arcade";
      const h = building(
        -40,
        -30,
        80,
        60,
        arcade ? 2 : 3,
        "#aa82ec",
        lit,
        true,
      );
      for (const i of [0, 1])
        box(
          -43,
          -32,
          h + i * 4,
          86,
          64,
          4,
          i ? "#583a97" : "#fc6996",
          i ? "#8472c3" : "#ff99b8",
        );
      sign(
        -36,
        35,
        h - 3,
        72,
        arcade ? "ARCADE" : "PIXEL PIER",
        "#44265e",
        "#fff291",
      );
      for (const x of [-39, 32]) box(x, 32, 0, 6, 5, h - 2, "#fc6ab3");
      if (arcade) {
        for (let i = 0; i < 7; i++)
          dot(-62 + i * 10, -h + 7 + i * 5, 2, "#ffe572");
        for (let i = 0; i < 3; i++) box(13 + i * 8, 40, 0, 7, 7, 12, colors[i]);
      } else {
        // Rooftop neon controller.
        const v = -h - 26;
        rect(-20, v + 7, 5, 22, ink);
        rect(15, v + 7, 5, 22, ink);
        for (const [r, color] of [
          [16, ink],
          [13, "#7953ba"],
        ] as const) {
          dot(-18, v, r, color);
          dot(18, v, r, color);
          rect(-18, v - r, 36, r * 1.8, color);
        }
        rect(-25, v - 2, 15, 5, cream);
        rect(-20, v - 7, 5, 15, cream);
        dot(13, v + 2, 4, "#69efd7");
        dot(22, v - 4, 4, "#ff997b");
      }
    } else if (id === "it") {
      building(-37, -36, 74, 70, 2, "#7baad5", lit, true);
      box(-26, -26, 31, 52, 52, 78, "#5795cc");
      for (let i = 0; i < 6; i++)
        windows(-26, -26, 32 + i * 13, 52, 52, 13, lit, true);
      for (const i of [-27, -4, 22]) box(i, 25, 31, 4, 3, 81, "#b1e1ee");
      box(-29, -29, 109, 58, 58, 4, "#384a78", "#92def3");
      box(-16, -16, 113, 32, 32, 9, "#538bbb", "#c7f4ef");
      mast(0, 0, 122, 22);
      mast(9, 3, 122, 12);
      sign(-34, 37, 31, 62, "STACK", "#263b61", "#94ecff");
    } else if (id === "health") {
      building(-36, -32, 72, 54, 5, "#f9f4d5", lit, true);
      box(-38, -34, 70, 76, 58, 4, "#39aa99", "#a4e8cf");
      building(-43, 14, 86, 23, 2, "#62cdb4", lit);
      unit(11, -27, 74);
      rect(-12, -99, 26, 26, "#157d79");
      rect(-4, -96, 10, 20, "#faffed");
      rect(-9, -91, 20, 10, "#faffed");
      sign(-36, 38, 31, 72, "+ CLINIC", "#148c81");
      box(23, 38, 0, 20, 9, 8, cream);
      box(25, 39, 8, 10, 7, 2, pink);
    } else if (id === "social") {
      building(-34, -30, 63, 60, 4, "#ff846f", lit);
      for (const z of [58]) box(-37, -33, z, 69, 66, 3, "#c64868", "#ffbc84");
      sign(-28, 31, 30, 51, "CHIRP", "#bf4663");
      box(-16, -20, 61, 34, 29, 8, "#f87787");
      mast(12, -15, 69, 21);
      poly(
        ink,
        [-22, -93],
        [24, -93],
        [24, -70],
        [1, -70],
        [-11, -60],
        [-11, -70],
        [-22, -70],
      );
      rect(-19, -90, 40, 17, cream);
      for (const i of [-10, 1, 12]) dot(i, -82, 3.5, "#f75e78");
    } else if (id === "retail") {
      building(-41, -29, 82, 58, 2, "#ffb64f", lit, true);
      for (let i = 0; i < 10; i++) {
        const x = -42 + i * 8.4,
          color = i % 2 ? cream : "#ee624c";
        poly(
          color,
          project(x, 30, 23),
          project(x + 8.5, 30, 23),
          project(x + 8.5, 45, 16),
          project(x, 45, 16),
        );
        box(x, 44, 11, 8.4, 1, 5, color, color);
      }
      sign(-37, 31, 39, 74, "MARKET", "#b04f40");
      for (let i = 0; i < 3; i++)
        box(28, 35 + i * 5, 0, 12, 5, 7, "#986347", colors[i]);
      for (const x of [5, 26]) unit(x, -21, 32);
    } else {
      building(-42, -25, 84, 50, 3, "#edac56", lit);
      pitched(-42, -25, 84, 50, 46, 17, "#5275a5");
      box(-17, 11, 0, 34, 23, 53, "#fdd891");
      for (const x of [-17, -7, 4, 14]) box(x, 34, 0, 4, 4, 30, cream);
      pitched(-17, 11, 34, 23, 53, 16, "#4f6b99");
      dot(-35, -31, 8, ink);
      dot(-35, -31, 6.5, cream);
      line(ink, 1.5, [-35, -36], [-35, -31], [-31, -29]);
    }
    if (owned) {
      mast(43, 22, 0, 47);
      poly("#175467", [21, -14], [46, -19], [46, -5], [21, 0]);
      poly("#ffce4d", [21, -16], [46, -21], [46, -9], [21, -4]);
      dot(33, -12, 3.4, cream);
    }
  }
  return { apartment, landmark };
}

type Actor = { depth: number; draw: () => void };
function layer(
  w: number,
  h: number,
  scale: number,
  paint: (g: CanvasRenderingContext2D) => void,
) {
  const surface = document.createElement("canvas");
  surface.width = w * scale;
  surface.height = h * scale;
  const context = surface.getContext("2d")!;
  context.scale(scale, scale);
  context.translate(w / 2, h / 2);
  paint(context);
  return (c: CanvasRenderingContext2D, u: number, v: number) =>
    c.drawImage(surface, u - w / 2, v - h / 2, w, h);
}

// Cache the static shore and buildings. Moving objects enter the same depth
// order as the scenery, so a tram or pedestrian can pass behind a roof.
export function portRenderer(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d", { alpha: false })!;
  const { line, rect, box, poly, dot } = pens(c);
  const base = layer(2000, 1800, 1, landscape);
  const trees = Array.from({ length: 4 }, (_, i) =>
    layer(44, 52, 2, (g) => pens(g).tree(0, 17, 14, i)),
  );
  let sprites: Actor[] = [];
  let daylight = "";
  let lastSites = "";
  let landmarks: Actor[] = [];
  function scenery(night: boolean) {
    sprites = [];
    function place(
      x: number,
      y: number,
      paint: (u: number, v: number) => void,
    ) {
      const [u, v] = project(x, y);
      sprites.push({ depth: v, draw: () => paint(u, v) });
    }
    let seed = 432;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    function sapling(x: number, y: number) {
      if (
        !clearOfRoads(x, y, 5) ||
        Math.abs(x - stationX) < 20 ||
        (Math.abs(x - stationX) < 92 && y > 16 && y < 57)
      )
        return;
      const tree =
        trees[rand() < 0.07 ? 2 : rand() < 0.5 ? 0 : rand() < 0.7 ? 1 : 3];
      place(x, y, (u, v) => tree(c, u, v - 17));
    }
    const buildings = new Map<string, ReturnType<typeof layer>>();
    function block(x: number, y: number, n: number, house = false) {
      const color = [
        "#dc9874",
        "#ecc182",
        "#9bbac1",
        "#f5cb93",
        "#9f97bc",
        "#d88068",
      ][Math.floor(rand() * 6)];
      const key = color + n + house;
      let tile = buildings.get(key);
      const h = n * 14 + 65;
      if (!tile) {
        tile = layer(110, h, 1.5, (g) => {
          g.translate(0, h / 2 - 22);
          architecture(g, night).apartment(
            house ? 28 : 39,
            house ? 27 : 37,
            n,
            color,
            house,
          );
        });
        buildings.set(key, tile);
      }
      place(x, y, (u, v) => tile(c, u, v - h / 2 + 22));
    }
    // Clusters of apartments give way to cottages and woods on the far shore.
    for (let x = -830; x <= 310; x += 58)
      for (let y = -808; y <= 290; y += 58) {
        if (x > -360 && y > -345) continue;
        if (!clearOfRoads(x, y, 24) || Math.abs(x - stationX) < 47) continue;
        if (rand() < 0.18) {
          for (let j = 0; j < 4; j++) sapling(x + rand() * 35, y + rand() * 35);
          continue;
        }
        block(x, y, 2 + Math.floor(rand() * 6), false);
        sapling(x - 21, y + 20);
        sapling(x + 23, y - 20);
      }
    for (const [x, y, n] of [
      [-277, -247, 4],
      [-212, -151, 2],
      [-274, -194, 3],
      [-64, -265, 6],
      [-7, -265, 4],
      [236, -265, 3],
      [256, -115, 2],
      [-278, 51, 2],

      [255, -38, 2],
      [202, -113, 2],
      [-280, 248, 1],
      [-204, 261, 2],
      [15, 258, 2],
      [143, 236, 1],
    ])
      if (clearOfRoads(x, y, n <= 2 ? 13 : 20)) block(x, y, n, n <= 2);
    for (const [x, y] of [
      [-165, -148],
      [-269, -135],
      [-207, -260],
      [145, -142],
      [194, -141],
      [18, 71],
      [-41, 75],
      [-255, 54],
      [-182, 70],
      [128, 200],
      [207, 146],
      [128, 231],
      [25, 237],
    ]) {
      for (let j = 0; j < 3; j++) sapling(x + j * 9, y + j * 2);
    }
    for (let j = 0; j < 7; j++) {
      block(-255 + j * 49, 565, 1 + (j % 2), true);
      block(570 + j * 44, -168, 2, true);
    }
    for (let k = -800; k <= 38; k += 26) {
      if (Math.abs(k + 121) > 34) sapling(k, 500 + rand() * 40);
      if (Math.abs(k + 85) > 34) sapling(506 + rand() * 30, k);
    }
    for (const [x, y, dx, dy, count] of [
      [-309, -282, 0, 34, 5],
      [-292, -53, 0, 24, 6],
      [-301, 136, 0, 23, 7],
      [-179, 254, 23, 0, 2],
      [43, -282, 0, 22, 3],
      [49, -134, 0, 0, 1],
      [118, -149, 21, 0, 3],

      [245, 93, 22, 0, 3],
      [257, 158, 0, 20, 4],
      [123, 148, 0, 24, 4],
      [-69, 262, 25, 0, 3],
      [33, 168, 0, 24, 4],

      [-141, -274, 0, 24, 3],
      [-93, -140, 25, 0, 6],
      [241, -269, 24, 0, 2],
      [277, -220, 0, 25, 4],
      [-160, -55, 0, 25, 2],
      [-260, 75, 24, 0, 4],
      [253, 59, 23, 0, 2],
      [-516, 252, 26, 0, 6],
    ]) {
      for (let j = 0; j < count; j++)
        sapling(x + dx * j + rand() * 6, y + dy * j + rand() * 6);
    }
    for (const [x, y] of [
      [-336, 108],
      [-336, -72],
      [-119, -315],
      [87, -315],
      [295, 77],
      [-76, 108],
    ]) {
      if ((y === 303 && x > 0) || (x === 305 && y > 0)) continue;
      for (const delta of [-21, 21])
        place(x + delta, y + delta, (u, v) => {
          rect(u - 1, v - 17, 2, 17, ink);
          rect(u - 2, v - 19, 5, 5, cream);
          rect(u - 3, v - 20, 7, 2, ink);
          if (night) dot(u, v - 16, 9, "#ffcf603b");
        });
    }
    viaduct();
    for (const [x, y] of [
      [-121, 240],
      [207, -85],
    ]) {
      place(x, y, (u, v) => {
        c.save();
        c.translate(u, v);
        if (x > 0) c.scale(-1, 1);
        rect(-23, -41, 3, 31, ink);
        rect(21, -18, 3, 30, ink);
        c.transform(1, 0.5, 0, 1, 0, -32);
        rect(-24, -4, 50, 12, cream);
        rect(-23, -3, 48, 10, "#26716d");
        c.font = "bold 7px sans-serif";
        c.fillStyle = cream;
        if (x > 0) c.scale(-1, 1);
        c.fillText(x > 0 ? "↑ 01   ↗  02" : "↖ 01   ↑  02", -18, 5);
        c.restore();
      });
    }
    // Striped lighthouse at the entrance to the harbor.
    place(324, 18, (u, v) => {
      c.save();
      c.translate(u, v);
      dot(0, 0, 25, "#a09686", 12);
      for (let i = 0; i < 5; i++) {
        const r = 16 - i * 1.6;
        poly(
          i % 2 ? "#f56050" : cream,
          [-r, -12 * i],
          [r, -12 * i],
          [r - 1, -12 * i - 12],
          [1 - r, -12 * i - 12],
        );
      }
      rect(-13, -63, 26, 4, ink);
      rect(-8, -75, 16, 13, "#ffcf54");
      poly("#b53848", [-13, -75], [0, -86], [13, -75]);
      rect(-2, -42, 4, 7, ink);
      c.restore();
    });
    for (const [a, b] of [
      [-121, 345],
      [-121, 465],
      [365, -85],
      [471, -85],
    ]) {
      for (const d of [-27, 27])
        place(a + (a < 0 ? d : 0), b + (a < 0 ? 0 : d), (u, v) => {
          rect(u - 3, v - 37, 6, 38, "#ce5848");
          rect(u - 3, v - 37, 2, 38, "#ffab75");
          rect(u - 4, v - 39, 8, 4, cream);
          const dir = a < 0 ? -1 : 1;
          if (a === 365 || b === 345)
            line(
              "#d7684d",
              2,
              [u, v - 36],
              [u + dir * 29, v + 1],
              [u + dir * 58, v + 21],
              [u + dir * 92, v + 26],
              [u + dir * (a < 0 ? 120 : 106), v + (a < 0 ? 24 : 17)],
            );
        });
    }
  }
  // The two platforms sit outside the running lines. Sort each short
  // span with the city so the train crosses above streets and behind towers.
  const railZ = 41;
  function viaduct() {
    const { ground } = pens(c);
    for (let y = -1120; y < 1090; y += 68) {
      const start = y;
      const z = railZ;
      const pier = () => {
        const baseY = start + 6;
        if ([108, -85, -315, -597, 267].some((v) => Math.abs(v - baseY) < 25))
          return;
        const water = baseY > 285 && baseY < 485;
        const h = water ? 21 : 0;
        box(stationX - 2, baseY - 4, -h, 4, 8, z - 9 + h, "#b8ac9e");
        box(stationX - 11, baseY - 5, z - 12, 22, 10, 6, "#beaca6");
        box(stationX - 17, baseY - 5, z - 7, 34, 10, 4, "#f2d3ae");
      };
      sprites.push({ depth: (stationX + y) / 2 + 2, draw: pier });
      for (let k = 0; k < 68; k += 17) {
        const b = y + k;
        sprites.push({
          depth: (stationX + b + 9) / 2 + 3,
          draw: () => {
            box(
              stationX - 17,
              b,
              z - 5,
              34,
              17.26,
              5,
              "#666a7d",
              "#747782",
              "#4e5267",
            );
            for (const x of [stationX - 8, stationX + 8]) {
              for (let j = 1; j < 17; j += 4)
                ground(x - 6, b + j, 12, 1.8, "#413c56", z + 0.1);
              for (const a of [-4, 3])
                ground(x + a, b, 1.6, 17.25, "#f2ddbf", z + 1);
            }
            ground(stationX + 16, b, 2, 17.25, "#efc8a1", z + 1);
            ground(stationX - 17, b, 2, 17.25, "#fce3bc", z + 1);
          },
        });
      }
    }
    for (const side of [-1, 1]) {
      const x = side < 0 ? 47 : 105;
      for (const y of [-42, 58]) {
        sprites.push({
          depth: (x + y) / 2,
          draw: () => {
            box(x + 5, y, 0, 9, 8, railZ - 5, "#cec1af");
            box(x + 2, y, railZ - 11, 16, 8, 6, "#988379");
          },
        });
      }
      sprites.push({
        depth: side < 0 ? 25 : 86,
        draw: () => {
          box(x, -58, railZ - 5, 22, 140, 7, "#5c5774", "#ffefcb");
          ground(side < 0 ? x + 19 : x, -58, 3, 140, "#ffac32", railZ + 2.2);
          for (let j = 0; j < 17; j++) {
            const a = side < 0 ? x - 34 + j * 2 : x + 54 - j * 2;
            box(a, 32, 0, 2.2, 12, (j + 1) * 2.5, "#998a88", "#f8d7ae");
          }
          const outer = side < 0 ? x - 34 : x + 56,
            inner = side < 0 ? x : x + 22;
          for (const y of [32, 44])
            line(ink, 1.6, project(outer, y, 6), project(inner, y, 49));
        },
      });
    }
  }
  function railTraffic(
    all: Actor[],
    time: number,
    night: boolean,
    offices: number,
  ) {
    for (const direction of [1, -1] as const) {
      const run = trainAt(time, direction);
      const x = stationX + direction * 8;
      const z = railZ + 2;
      const body = direction === 1 ? "#ff9353" : "#4dd2cf";
      for (const offset of [-960, 0, 960]) {
        for (let car = -1; car <= 1; car++) {
          const y = run.y + car * 45 + offset;
          if (Math.abs(y) > 1080) continue;
          all.push({
            depth: (x + y) / 2 + 12,
            draw: () => {
              box(x - 6, y - 21, z, 12, 43, 3, "#35384b", "#545664");
              box(x - 7, y - 22, z + 3, 14, 44, 13, body, cream, "#f7e5c4");
              box(x - 6, y - 21, z + 16, 12, 42, 2, body, "#fff7e4");
              box(x - 4, y - 12, z + 18, 8, 14, 1.8, "#a3a4ad", "#dedadb");
              if (car === 1) {
                box(x - 6, y + 22, z + 8, 12, 0.5, 6, ink, ink);
                for (const a of [-5, 5]) {
                  const [u, v] = project(x + a, y + 23, z + 6);
                  dot(u, v, 1.5, direction === 1 ? "#fff7ba" : "#fb5750");
                  if (night && direction === 1) dot(u, v, 5, "#ffe97259");
                }
              }
              for (const j of [-19, -12, 6, 13])
                box(
                  x + 7,
                  y + j,
                  z + 8,
                  0.5,
                  6,
                  6,
                  ink,
                  ink,
                  night ? "#ffd674" : "#325474",
                );
              box(x + 7, y - 22, z + 4, 0.4, 44, 2, body, body, body);
              box(x + 7, y - 5, z + 4, 0.5, 10, 11, ink, ink, ink);
              for (const a of [-1, 1]) {
                const position = y + (a < 0 ? -5 : 0) + a * 4 * run.doors;
                box(x + 7.6, position, z + 4, 0.5, 4.5, 11, body, body, body);
                box(x + 8, position + 1, z + 8, 0.5, 2.5, 6, ink, ink, teal);
              }
            },
          });
        }
      }
      const platform = direction === 1 ? 106 : 68;
      // More offices mean more commuters. Arrivals clear the doors before
      // the waiting group boards. Both groups use the platform stairs.
      for (let i = 0; i < 8 + offices; i++) {
        const arriving = i % 2 === 1;
        const door = stopY + ((i % 3) - 1) * 45;
        const stagger = (i % 5) * 0.19;
        const clock = (run.time + 30 - stagger) % 30;
        const approach = arriving ? clock - 9.9 : 13.7 - clock;
        if (approach < 0 || approach > 12) continue;
        const walk = Math.min(1, approach / 1.2);
        const along = Math.max(0, Math.min(1, (approach - 2) / 6));
        const stairs = Math.max(0, (approach - 8) / 4);
        const px =
          platform +
          direction *
            (-4 +
              walk * (8 + (i % 4) * 2) +
              along * (17 - (i % 4) * 2) +
              stairs * 34);
        const waiting = door + (((i * 7) % 18) - 9) * walk;
        const py = waiting + (38 - waiting) * along;
        const [u, v] = project(px, py, z * (1 - stairs));
        all.push({
          depth: direction === 1 ? 112 : 36,
          draw: () => {
            const step = Math.sin(time * 9 + i);
            rect(u - 2, v - 4, 1.6, 4 + step, ink);
            rect(u + 0.5, v - 4, 1.6, 4 - step, ink);
            rect(u - 2.3, v - 8, 4.6, 5, colors[i % 6]);
            dot(u, v - 10, 2.4, "#c57a53");
            rect(u - 2.5, v - 12, 5, 2.3, ink);
          },
        });
      }
      all.push({
        depth: direction === 1 ? 113 : 37,
        draw: () => {
          const roofX = direction === 1 ? 111 : 46;
          const start = direction === 1 ? -42 : -53;
          const length = direction === 1 ? 44 : 106;
          for (const y of [start + 3, start + length - 5]) {
            box(roofX + 8, y, z, 2, 2, 19, ink);
            box(roofX + 3, y, z + 16, 13, 2, 3, "#56657a");
          }
          box(roofX, start, z + 19, 18, length, 3, "#145677", "#428da6");
          for (let j = 2; j < length - 1; j += 9)
            box(roofX + 3, start + j, z + 22, 12, 7, 1, "#5ba8ba", "#9cdbdb");
          if (direction === 1) {
            const [u, v] = project(roofX + 18, start + length, z + 23);
            c.save();
            c.transform(1, -0.5, 0, 1, u, v);
            rect(0, -1, 44, 11, ink);
            rect(1, 0, 42, 9, "#006964");
            c.font = "bold 7px sans-serif";
            c.fillStyle = cream;
            c.fillText("JUNIPER", 5, 7);
            c.restore();
            dot(u + 3, v - 6, 5.8, ink);
            dot(u + 3, v - 6, 4.6, cream);
            line(ink, 1, [u + 3, v - 10], [u + 3, v - 6], [u + 6, v - 6]);
          }
          for (const y of [-57, 78]) {
            const a = direction === 1 ? 126 : 48;
            for (let j = 0; j < 5; j++)
              box(a - 1, y + j * 5 * (y < 0 ? 1 : -1), z, 1, 1, 6, ink);
            line(
              ink,
              1,
              project(a, y, z + 6),
              project(a, y + 20 * (y < 0 ? 1 : -1), z + 6),
            );
          }
          const [u, v] = project(platform, 71, z);
          rect(u, v - 16, 2, 16, ink);
          rect(u - 2, v - 19, 6, 9, ink);
          dot(u + 1, v - 15, 2.3, run.doors > 0 ? "#ff6b55" : "#62fd9a");
        },
      });
    }
  }

  function boat(u: number, v: number, t: number, dir: number) {
    c.save();
    c.translate(u, v);
    c.scale(dir, 1);
    for (let i = 0; i < 9; i++)
      rect(
        -20 - i * 6,
        (i % 2 ? 1 : -1) * (3 + i * 0.9) + Math.sin(t * 3 + i) * 2,
        5,
        1.5,
        "#c4fafaac",
      );
    dot(0, 0, 26, "#16497655", 6);
    poly(cream, [-24, -8], [27, -8], [18, 1], [-16, 1]);
    line("#ec684c", 3, [-21, -5], [22, -5]);
    rect(-13, -17, 25, 9, "#fff7da");
    for (let i = -10; i < 10; i += 7) rect(i, -15, 5, 5, "#445578");
    rect(-16, -19, 29, 3, ink);
    rect(-7, -25, 5, 6, "#ef675b");
    c.restore();
  }
  return function draw(
    camera: Camera,
    sites: Site[],
    selected: string,
    hover: string,
    day: number,
    t: number,
  ) {
    const { x, y, scale } = camera;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (
      canvas.width !== Math.round(w * ratio) ||
      canvas.height !== Math.round(h * ratio)
    ) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = "#77d2d1";
    c.fillRect(0, 0, w, h);
    c.translate(x, y);
    c.scale(scale, scale);
    const time = ambientForDay(day);
    const night = time === "night";
    if (daylight !== time) {
      daylight = time;
      scenery(night);
      lastSites = "";
    }
    base(c, 0, 0);
    for (let y = -920; y < 840; y += 16) {
      const [a, b] = project(stationX, y);
      line("#20233d33", 19, [a + 8, b + 4], [a - 8, b + 12]);
    }
    const key = JSON.stringify([sites, selected, hover]);
    if (key !== lastSites) {
      lastSites = key;
      landmarks = sites.map((site) => {
        const tile = layer(226, 220, 2, (g) => {
          g.translate(0, 49);
          if (site.plan && !site.owned) g.globalAlpha = 0.75;
          architecture(g, night).landmark(
            site,
            site.id === selected,
            site.id === hover,
          );
        });
        const [u, v] = project(site.x, site.y);
        return { depth: v, draw: () => tile(c, u, v - 49) };
      });
    }
    const all = sprites.concat(landmarks);
    railTraffic(all, t, night, sites.filter((s) => s.owned).length);
    for (const { x: a, y: b, index: i, bus, walker, dx, dy } of traffic(t)) {
      const [u, v] = project(a, b);
      all.push({
        depth: v,
        draw: () => {
          if (walker) {
            const step = Math.sin(t * 9 + i);
            rect(u - 2, v - 4, 1.6, 4 + step, ink);
            rect(u + 1, v - 4, 1.6, 4 - step, ink);
            rect(u - 2.5, v - 9, 5, 6, colors[i % 6]);
            dot(u, v - 10, 2.8, i % 2 ? "#9b5f49" : "#ffbc86");
            rect(u - 3, v - 13, 6, 2.5, ink);
            return;
          }
          const l = bus ? 12 : 6,
            paint = colors[i % 6];
          const corner = (x: number, y: number, z: number) =>
            project(a + x * dx - y * dy, b + x * dy + y * dx, z);
          const bottom = [
            corner(-l, -4, 0),
            corner(l, -4, 0),
            corner(l, 4, 0),
            corner(-l, 4, 0),
          ];
          const top = bottom.map(([x, y]): Point => [x, y - 5]);
          const roof = [
            corner(2 - l, -3, 10),
            corner(l - 2, -3, 10),
            corner(l - 2, 3, 10),
            corner(2 - l, 3, 10),
          ];
          for (let j = 0; j < 4; j++) {
            const k = (j + 1) % 4;
            if (bottom[k][0] < bottom[j][0]) {
              poly(tint(paint, 0.85), bottom[j], bottom[k], top[k], top[j]);
              poly(teal, top[j], top[k], roof[k], roof[j]);
            }
          }
          poly(paint, ...roof);
          const side = dx > dy ? 4 : -4;
          for (const q of [2 - l, l - 2]) {
            const [x, y] = corner(q, side, 0);
            dot(x, y, 1.8, ink);
          }
          if (bus)
            for (let q = -8; q < 10; q += 5)
              line(cream, 1, corner(q, side, 5), corner(q, side * 0.75, 10));
        },
      });
    }
    for (let i = 0; i < 3; i++) {
      const u = (((t * 21 + 345 * i) % 1140) - 570) * (i % 2 ? -1 : 1),
        v = 427 - Math.abs(u) / 2 + i * 16;
      const a = v + u / 2,
        b = v - u / 2;
      if (Math.abs(a + 121) < 42 || Math.abs(b + 85) < 42) continue;
      all.push({
        depth: v,
        draw: () => boat(u, v + Math.sin(t * 3 + i), t, i % 2 ? -1 : 1),
      });
    }
    all.sort((a, b) => a.depth - b.depth);
    for (const obj of all) {
      if (obj.depth < -y / scale - 65 || obj.depth > (h - y) / scale + 170)
        continue;
      obj.draw();
    }
    for (const site of sites) {
      const [u, v] = project(site.x, site.y);
      if (site.owned && site.progress !== undefined) {
        for (let i = 0; i < 4; i++) {
          const phase = (i / 4 + t * 0.6) % 1;
          dot(
            u + Math.cos(i * 8) * 23,
            v - 38 - phase * 60,
            3 * (1 - phase),
            "#fff179",
          );
        }
      }
    }
    if (h > w * 1.4) {
      const mist = c.createLinearGradient(0, -900, 0, -390);
      mist.addColorStop(0, "#84d8d3");
      mist.addColorStop(1, "#92cec900");
      c.fillStyle = mist;
      c.fillRect(-999, -900, 1998, 530);
    }
    if (night) {
      const [u, v] = project(324, 18, 69);
      const a = t * 0.8;
      poly(
        "#fff9c42b",
        [u, v],
        [u + Math.cos(a) * 280, v + Math.sin(a) * 140],
        [u + Math.cos(a + 0.22) * 280, v + Math.sin(a + 0.22) * 140],
      );
      dot(u, v, 8, "#ffdd78");
    }
    const wash = night
      ? "#1e236a66"
      : time === "evening"
        ? "#ff705e22"
        : time === "morning"
          ? "#fff8a00a"
          : "#ffd9860a";
    rect(-1400, -1100, 2800, 2200, wash);
    if (night) {
      for (const site of sites) {
        if (!site.owned && site.id !== "home") continue;
        const [u, v] = project(site.x, site.y, 18);
        const glow = c.createRadialGradient(u, v, 0, u, v, 77);
        glow.addColorStop(0, "#ffdb7380");
        glow.addColorStop(1, "#ffda7000");
        c.fillStyle = glow;
        c.fillRect(u - 77, v - 77, 154, 154);
      }
    }
    for (let i = 0; i < 6; i++) {
      const u = ((t * 21 + i * 221) % 1350) - 675,
        v = 182 + Math.sin(i * 5 + t * 0.6) * 47 + (i % 3) * 18;
      const s = Math.sin(t * 5 + i) * 3;
      line("#fff9df", 2, [u - 6, v - s], [u, v + 2], [u + 6, v - s]);
    }
  };
}
