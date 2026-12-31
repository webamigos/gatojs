import { create, type ThemeVars } from "storybook/theming/create";

export type Theme = "light" | "dark";

const PREFERS_DARK = "(prefers-color-scheme: dark)";
const BRAND = {
  brandTitle: "GatoJS components",
  brandUrl: "https://docs.gatojs.com/guides/components",
  brandTarget: "_blank",
} as const;

export const STORYBOOK_THEMES: Record<Theme, ThemeVars> = {
  light: create({
    ...BRAND,
    base: "light",
    colorSecondary: "#2563eb",
    appBg: "#f4f7fb",
    appContentBg: "#f4f7fb",
    appPreviewBg: "#f4f7fb",
  }),
  dark: create({
    ...BRAND,
    base: "dark",
    colorSecondary: "#5f92fa",
    appBg: "#0b1424",
    appContentBg: "#0b1424",
    appPreviewBg: "#0b1424",
    barBg: "#101c31",
    barSelectedColor: "#8fb4ff",
    barHoverColor: "#8fb4ff",
    inputBg: "#101c31",
    buttonBg: "#101c31",
    booleanBg: "#101c31",
    textColor: "#e8edf6",
    textMutedColor: "#8a97ab",
  }),
};

export function themeOf(choice: unknown): Theme {
  if (choice === "light" || choice === "dark") {
    return choice;
  }
  return window.matchMedia(PREFERS_DARK).matches ? "dark" : "light";
}

export function onSystemThemeChange(listener: () => void): () => void {
  const system = window.matchMedia(PREFERS_DARK);
  system.addEventListener("change", listener);
  return () => system.removeEventListener("change", listener);
}
