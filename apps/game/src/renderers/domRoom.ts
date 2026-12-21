import type { Renderer } from "./contracts.ts";
import { readoutParts } from "./readout.ts";
import { ROOM_CSS } from "./roomCss.ts";
import type { Scene } from "./scene.ts";

type RoomOptions = {
  document?: Document;
};

function attr(element: Element, name: string, value: string) {
  element.setAttribute(name, value);
}

/**
 * CSS-room renderer. It owns its DOM, injected stylesheet and seat nodes;
 * mount() builds them, render() only reads the frozen Scene, and dispose()
 * removes everything it created.
 */
export function createRoomRenderer(options: RoomOptions = {}): Renderer {
  let doc: Document | null = null;
  let container: HTMLElement | null = null;
  let style: HTMLStyleElement | null = null;
  let root: HTMLElement | null = null;
  let dayEl: HTMLElement | null = null;
  let cashEl: HTMLElement | null = null;
  let staffEl: HTMLElement | null = null;
  let allocationEl: HTMLElement | null = null;
  let plantEl: HTMLElement | null = null;
  let people: HTMLElement[] = [];

  function seat(index: number): HTMLElement {
    const person = doc!.createElement("div");
    person.className = "hd-person";
    person.setAttribute("data-seat", String(index));
    person.style.right = `calc(12% + ${30 + index * 54}px)`;
    return person;
  }

  function mount(target: HTMLElement) {
    if (root) throw Error("Room renderer is already mounted");
    doc = options.document ?? globalThis.document;
    if (!doc) throw Error("Room renderer needs a document");
    container = target;

    style = doc.createElement("style");
    attr(style, "data-renderer-style", "room");
    style.textContent = ROOM_CSS;
    doc.head.appendChild(style);

    root = doc.createElement("div");
    root.className = "hd-scene";
    attr(root, "data-renderer", "room");
    attr(root, "aria-label", "Bedroom studio");

    const windowEl = doc.createElement("div");
    windowEl.className = "hd-window";
    for (let i = 0; i < 3; i++) windowEl.appendChild(doc.createElement("i"));

    const plant = doc.createElement("div");
    plant.className = "hd-plant";
    plant.setAttribute("aria-hidden", "true");
    plant.textContent = "✳";
    plantEl = plant;

    const desk = doc.createElement("div");
    desk.className = "hd-desk";

    const monitor = doc.createElement("div");
    monitor.className = "hd-monitor";

    const stats = doc.createElement("div");
    stats.className = "hd-stats";
    dayEl = doc.createElement("span");
    attr(dayEl, "data-scene", "day");
    cashEl = doc.createElement("strong");
    attr(cashEl, "data-scene", "cash");
    staffEl = doc.createElement("em");
    attr(staffEl, "data-scene", "staff");
    allocationEl = doc.createElement("span");
    attr(allocationEl, "data-scene", "allocation");
    stats.appendChild(dayEl);
    stats.appendChild(cashEl);
    stats.appendChild(staffEl);
    stats.appendChild(allocationEl);

    root.appendChild(windowEl);
    root.appendChild(plant);
    root.appendChild(desk);
    root.appendChild(monitor);
    root.appendChild(stats);
    container.appendChild(root);
    people = [];
  }

  function render(scene: Scene) {
    if (
      !root ||
      !dayEl ||
      !cashEl ||
      !staffEl ||
      !allocationEl ||
      !plantEl ||
      !doc
    )
      throw Error("Room renderer is not mounted; call mount() first");
    const parts = readoutParts(scene);
    dayEl.textContent = parts.dayLine;
    cashEl.textContent = parts.cash;
    staffEl.textContent = parts.staffLine;
    allocationEl.textContent = parts.allocation;
    plantEl.style.display = scene.props.includes("plant") ? "" : "none";
    attr(root, "data-day", String(scene.day));
    attr(root, "data-activity", scene.activity);
    attr(root, "data-ambient", scene.ambient);
    attr(root, "data-props", scene.props.join(","));
    attr(root, "data-staff-present", String(scene.visibleStaff.length));
    attr(root, "data-allocation", scene.allocation?.id ?? "none");
    attr(
      root,
      "data-deadline-risk",
      scene.allocation?.deadlineRiskLabel ?? "none",
    );

    while (people.length > scene.visibleStaff.length) {
      people.pop()!.remove();
    }
    while (people.length < scene.visibleStaff.length) {
      const person = seat(people.length);
      root.appendChild(person);
      people.push(person);
    }
    people.forEach((person, index) => {
      const view = scene.visibleStaff[index];
      attr(person, "data-staff-id", view.id);
      attr(person, "title", `${view.name} · ${view.role}`);
    });
  }

  function dispose() {
    if (style) style.remove();
    if (root) root.remove();
    for (const person of people) person.remove();
    people = [];
    root = null;
    style = null;
    container = null;
    dayEl = null;
    cashEl = null;
    staffEl = null;
    allocationEl = null;
    plantEl = null;
    doc = null;
  }

  return { kind: "room", mount, render, dispose };
}
