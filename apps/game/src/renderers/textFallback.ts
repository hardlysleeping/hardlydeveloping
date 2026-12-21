import type { Renderer } from "./contracts.ts";
import { readoutParts } from "./readout.ts";
import type { Scene } from "./scene.ts";

type TextOptions = {
  document?: Document;
};

/**
 * Text-only fallback renderer. Shows the same canonical readout (cash, day and
 * staff) as the visual room without requiring CSS art or a canvas.
 */
export function createTextRenderer(options: TextOptions = {}): Renderer {
  let doc: Document | null = null;
  let root: HTMLElement | null = null;
  let dayEl: HTMLElement | null = null;
  let cashEl: HTMLElement | null = null;
  let staffEl: HTMLElement | null = null;
  let activityEl: HTMLElement | null = null;
  let ambientEl: HTMLElement | null = null;

  function line(tag: string, sceneKey: string): HTMLElement {
    const el = doc!.createElement(tag);
    el.setAttribute("data-scene", sceneKey);
    root!.appendChild(el);
    return el;
  }

  function mount(target: HTMLElement) {
    if (root) throw Error("Text renderer is already mounted");
    doc = options.document ?? globalThis.document;
    if (!doc) throw Error("Text renderer needs a document");
    root = doc.createElement("div");
    root.className = "hd-text-scene";
    root.setAttribute("data-renderer", "text");
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", "Studio text view");
    dayEl = line("span", "day");
    cashEl = line("strong", "cash");
    staffEl = line("span", "staff");
    activityEl = line("span", "activity");
    ambientEl = line("span", "ambient");
    target.appendChild(root);
  }

  function render(scene: Scene) {
    if (!root || !dayEl || !cashEl || !staffEl || !activityEl || !ambientEl)
      throw Error("Text renderer is not mounted; call mount() first");
    const parts = readoutParts(scene);
    dayEl.textContent = parts.dayLine;
    cashEl.textContent = parts.cash;
    staffEl.textContent = parts.staffLine;
    activityEl.textContent = parts.activity;
    ambientEl.textContent = parts.ambient;
    root.setAttribute("data-day", String(scene.day));
  }

  function dispose() {
    if (root) root.remove();
    root = null;
    dayEl = null;
    cashEl = null;
    staffEl = null;
    activityEl = null;
    ambientEl = null;
    doc = null;
  }

  return { kind: "text", mount, render, dispose };
}
