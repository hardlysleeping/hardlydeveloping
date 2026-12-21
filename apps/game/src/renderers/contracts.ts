import type { Scene } from "./scene.ts";

/**
 * Renderer lifecycle: mount into a host element, render an immutable Scene as
 * often as needed, and dispose cleanly without touching game state.
 */
export type Renderer = {
  readonly kind: string;
  mount: (container: HTMLElement) => void;
  render: (scene: Scene) => void;
  dispose: () => void;
};
