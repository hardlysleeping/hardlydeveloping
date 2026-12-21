/**
 * Independent design tokens. Themes describe appearance only: they never hold
 * game state, staff, cash or saves, so swapping a theme cannot change a save
 * checksum. Renderers receive the read-only scene projection separately.
 */

export type ColorTokens = Readonly<{
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  onAccent: string;
  sky: string;
  sun: string;
  floor: string;
  panel: string;
  panelFg: string;
  line: string;
}>;

export type FontTokens = Readonly<{
  body: string;
  button: string;
  display: string;
}>;

export type SpaceTokens = Readonly<{
  pageX: string;
  pageBottom: string;
  gap: string;
}>;

export type RadiusTokens = Readonly<{
  control: string;
  scene: string;
  panel: string;
}>;

export type DesignTokens = Readonly<{
  color: ColorTokens;
  font: FontTokens;
  space: SpaceTokens;
  radius: RadiusTokens;
}>;

const sharedTypography = {
  font: {
    body: "16px/1.45 system-ui",
    button: "600 14px system-ui",
    display: "700 20px system-ui",
  },
  space: {
    pageX: "20px",
    pageBottom: "52px",
    gap: "16px",
  },
  radius: {
    control: "9px",
    scene: "18px",
    panel: "12px",
  },
} as const;

/** The default day palette ("mint"). */
export const mintTheme: DesignTokens = Object.freeze({
  color: Object.freeze({
    bg: "#f7f6ef",
    fg: "#143e37",
    muted: "#486763",
    accent: "#166452",
    onAccent: "#ffffff",
    sky: "#c5e6d4",
    sun: "#ffcc70",
    floor: "#b77c52",
    panel: "#faf7e6",
    panelFg: "#173434",
    line: "#89989066",
  }),
  font: Object.freeze({ ...sharedTypography.font }),
  space: Object.freeze({ ...sharedTypography.space }),
  radius: Object.freeze({ ...sharedTypography.radius }),
});

/** The night palette. Same typography, spacing and radii; different colors. */
export const nightTheme: DesignTokens = Object.freeze({
  color: Object.freeze({
    bg: "#162234",
    fg: "#fbf6e5",
    muted: "#adc3d9",
    accent: "#3a6460",
    onAccent: "#ffffff",
    sky: "#53547c",
    sun: "#fbeec8",
    floor: "#5a4650",
    panel: "#203047",
    panelFg: "#f6f0de",
    line: "#7086a066",
  }),
  font: Object.freeze({ ...sharedTypography.font }),
  space: Object.freeze({ ...sharedTypography.space }),
  radius: Object.freeze({ ...sharedTypography.radius }),
});

export const themes: Readonly<Record<"mint" | "night", DesignTokens>> =
  Object.freeze({ mint: mintTheme, night: nightTheme });

export type ThemeId = keyof typeof themes;
export const THEME_IDS: readonly ThemeId[] = Object.freeze(["mint", "night"]);

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && Object.hasOwn(themes, value);
}

function tokensFor(theme: ThemeId): DesignTokens {
  if (!isThemeId(theme)) throw Error(`Unknown theme "${String(theme)}"`);
  return themes[theme];
}

const kebab = (key: string) =>
  key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());

function groupVars(
  out: Record<string, string>,
  prefix: string,
  group: Readonly<Record<string, string>>,
) {
  for (const [key, value] of Object.entries(group))
    out[`--${prefix}${kebab(key)}`] = value;
}

/** CSS custom properties for a theme: colors, fonts, spacing and radii. */
export function cssVariables(theme: ThemeId): Readonly<Record<string, string>> {
  const tokens = tokensFor(theme);
  const vars: Record<string, string> = {};
  groupVars(vars, "", tokens.color);
  groupVars(vars, "font-", tokens.font);
  groupVars(vars, "space-", tokens.space);
  groupVars(vars, "radius-", tokens.radius);
  return Object.freeze(vars);
}

export function cssVarsText(theme: ThemeId): string {
  return Object.entries(cssVariables(theme))
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

export type ThemeTarget = {
  style: { setProperty(name: string, value: string): void };
};

/** Apply a theme's tokens as custom properties on a host element. */
export function applyTheme<T extends ThemeTarget>(
  target: T,
  theme: ThemeId,
): T {
  for (const [name, value] of Object.entries(cssVariables(theme)))
    target.style.setProperty(name, value);
  return target;
}
