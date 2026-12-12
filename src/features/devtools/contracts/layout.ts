export const MIN_PANEL_HEIGHT = 120;
export const MAX_PANEL_HEIGHT_RATIO = 0.9;
export const DEFAULT_PANEL_HEIGHT_RATIO = 0.33;
export const KEYBOARD_RESIZE_STEP = 24;
export const BUTTON_SIZE = 36;
export const BUTTON_EDGE_OFFSET = 16;
const BUTTON_TOP_GAP = 52;

export type PanelState = { open: boolean; height: number; maximized: boolean };

export function defaultPanelHeight(viewportHeight: number): number {
  return Math.round(viewportHeight * DEFAULT_PANEL_HEIGHT_RATIO);
}

export function maxPanelHeight(viewportHeight: number): number {
  return Math.floor(viewportHeight * MAX_PANEL_HEIGHT_RATIO);
}

export function clampPanelHeight(
  height: number,
  viewportHeight: number,
): number {
  return Math.max(
    MIN_PANEL_HEIGHT,
    Math.min(height, maxPanelHeight(viewportHeight)),
  );
}

export function nextHeightByKey(
  height: number,
  key: "ArrowUp" | "ArrowDown",
  viewportHeight: number,
): number {
  const delta =
    key === "ArrowUp" ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP;
  return clampPanelHeight(height + delta, viewportHeight);
}

export function clampButtonOffset(
  bottom: number,
  viewportHeight: number,
): number {
  return Math.min(
    Math.max(bottom, BUTTON_EDGE_OFFSET),
    viewportHeight - BUTTON_TOP_GAP,
  );
}

export function togglePanel(state: PanelState): PanelState {
  return { ...state, open: !state.open };
}

export function toggleMaximize(state: PanelState): PanelState {
  return { ...state, maximized: !state.maximized };
}

export function resizePanel(state: PanelState, height: number): PanelState {
  return { ...state, height, maximized: false };
}

export function shouldFadeTabStrip(strip: {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}): boolean {
  return strip.scrollWidth - strip.scrollLeft - strip.clientWidth > 1;
}
