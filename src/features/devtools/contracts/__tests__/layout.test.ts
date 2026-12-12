import { describe, expect, it } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import {
  DEFAULT_PANEL_HEIGHT_RATIO,
  MAX_PANEL_HEIGHT_RATIO,
  MIN_PANEL_HEIGHT,
  clampButtonOffset,
  clampPanelHeight,
  defaultPanelHeight,
  nextHeightByKey,
  resizePanel,
  shouldFadeTabStrip,
  toggleMaximize,
  togglePanel,
} from "../layout";

describe("layout constants", () => {
  it("uses the spec values", () => {
    expect(MIN_PANEL_HEIGHT).toBe(120);
    expect(MAX_PANEL_HEIGHT_RATIO).toBe(0.9);
    expect(DEFAULT_PANEL_HEIGHT_RATIO).toBe(0.5);
  });
});

describe("defaultPanelHeight", () => {
  it("is half of an 800 px and of a 1000 px viewport", () => {
    expect(defaultPanelHeight(800)).toBe(400);
    expect(defaultPanelHeight(1000)).toBe(500);
  });

  it("is half of a 900 px viewport", () => {
    expect(defaultPanelHeight(900)).toBe(450);
  });
});

describe("clampPanelHeight", () => {
  it("raises a too small height to 120", () => {
    expect(clampPanelHeight(50, 900)).toBe(120);
  });

  it("lowers a too large height to 90% of the viewport", () => {
    expect(clampPanelHeight(2000, 900)).toBe(810);
  });

  it("keeps a height inside the range", () => {
    expect(clampPanelHeight(500, 900)).toBe(500);
  });

  it("treats the bounds as inclusive and one pixel past them as clamped", () => {
    expect(clampPanelHeight(119, 900)).toBe(120);
    expect(clampPanelHeight(120, 900)).toBe(120);
    expect(clampPanelHeight(121, 900)).toBe(121);
    expect(clampPanelHeight(809, 900)).toBe(809);
    expect(clampPanelHeight(810, 900)).toBe(810);
    expect(clampPanelHeight(811, 900)).toBe(810);
  });

  propTest.prop([
    fc.integer({ min: -100000, max: 100000 }),
    fc.integer({ min: 400, max: 5000 }),
  ])("always lands between 120 and 90% of the viewport", (height, viewport) => {
    const result = clampPanelHeight(height, viewport);
    expect(result).toBeGreaterThanOrEqual(120);
    expect(result).toBeLessThanOrEqual(viewport * 0.9);
  });

  propTest.prop([
    fc.integer({ min: -100000, max: 100000 }),
    fc.integer({ min: 400, max: 5000 }),
  ])("is idempotent", (height, viewport) => {
    const once = clampPanelHeight(height, viewport);
    expect(clampPanelHeight(once, viewport)).toBe(once);
  });
});

describe("nextHeightByKey", () => {
  it("grows by 24 px on ArrowUp", () => {
    expect(nextHeightByKey(300, "ArrowUp", 900)).toBe(324);
  });

  it("shrinks by 24 px on ArrowDown", () => {
    expect(nextHeightByKey(300, "ArrowDown", 900)).toBe(276);
  });

  it("stays at the minimum on ArrowDown", () => {
    expect(nextHeightByKey(120, "ArrowDown", 900)).toBe(120);
    expect(nextHeightByKey(130, "ArrowDown", 900)).toBe(120);
  });

  it("stays at the maximum on ArrowUp", () => {
    expect(nextHeightByKey(810, "ArrowUp", 900)).toBe(810);
    expect(nextHeightByKey(800, "ArrowUp", 900)).toBe(810);
  });
});

describe("clampButtonOffset", () => {
  it("keeps 16 px from the bottom edge at least", () => {
    expect(clampButtonOffset(0, 900)).toBe(16);
    expect(clampButtonOffset(15, 900)).toBe(16);
    expect(clampButtonOffset(16, 900)).toBe(16);
  });

  it("stops 52 px below the top edge", () => {
    expect(clampButtonOffset(2000, 900)).toBe(848);
    expect(clampButtonOffset(849, 900)).toBe(848);
    expect(clampButtonOffset(848, 900)).toBe(848);
  });

  it("keeps an offset inside the range", () => {
    expect(clampButtonOffset(300, 900)).toBe(300);
  });

  propTest.prop([
    fc.integer({ min: -100000, max: 100000 }),
    fc.integer({ min: 400, max: 5000 }),
  ])(
    "always lands between 16 and the viewport minus 52",
    (offset, viewport) => {
      const result = clampButtonOffset(offset, viewport);
      expect(result).toBeGreaterThanOrEqual(16);
      expect(result).toBeLessThanOrEqual(viewport - 52);
    },
  );
});

describe("panel reducers", () => {
  it("toggleMaximize maximizes and restores while keeping the height", () => {
    const maximized = toggleMaximize({
      open: true,
      height: 300,
      maximized: false,
    });
    expect(maximized.maximized).toBe(true);
    expect(toggleMaximize(maximized)).toEqual({
      open: true,
      height: 300,
      maximized: false,
    });
  });

  it("togglePanel flips open only", () => {
    expect(togglePanel({ open: false, height: 300, maximized: true })).toEqual({
      open: true,
      height: 300,
      maximized: true,
    });
    expect(togglePanel({ open: true, height: 300, maximized: false })).toEqual({
      open: false,
      height: 300,
      maximized: false,
    });
  });

  it("resizePanel sets the height and un-maximizes", () => {
    expect(
      resizePanel({ open: true, height: 300, maximized: true }, 250),
    ).toEqual({ open: true, height: 250, maximized: false });
  });

  it("resizePanel keeps a non-maximized panel non-maximized", () => {
    expect(
      resizePanel({ open: true, height: 300, maximized: false }, 410),
    ).toEqual({ open: true, height: 410, maximized: false });
  });
});

describe("shouldFadeTabStrip", () => {
  it("is false when nothing overflows", () => {
    expect(
      shouldFadeTabStrip({ scrollLeft: 0, clientWidth: 500, scrollWidth: 500 }),
    ).toBe(false);
    expect(
      shouldFadeTabStrip({ scrollLeft: 0, clientWidth: 500, scrollWidth: 400 }),
    ).toBe(false);
  });

  it("is true with overflow at the start", () => {
    expect(
      shouldFadeTabStrip({ scrollLeft: 0, clientWidth: 500, scrollWidth: 800 }),
    ).toBe(true);
  });

  it("is true in the middle of the strip", () => {
    expect(
      shouldFadeTabStrip({
        scrollLeft: 100,
        clientWidth: 500,
        scrollWidth: 800,
      }),
    ).toBe(true);
  });

  it("is false when scrolled to the end", () => {
    expect(
      shouldFadeTabStrip({
        scrollLeft: 300,
        clientWidth: 500,
        scrollWidth: 800,
      }),
    ).toBe(false);
  });

  it("is false half a pixel short of the end", () => {
    expect(
      shouldFadeTabStrip({
        scrollLeft: 299.5,
        clientWidth: 500,
        scrollWidth: 800,
      }),
    ).toBe(false);
  });

  it("is false exactly one pixel short of the end", () => {
    expect(
      shouldFadeTabStrip({
        scrollLeft: 299,
        clientWidth: 500,
        scrollWidth: 800,
      }),
    ).toBe(false);
  });

  it("is true two pixels short of the end", () => {
    expect(
      shouldFadeTabStrip({
        scrollLeft: 298,
        clientWidth: 500,
        scrollWidth: 800,
      }),
    ).toBe(true);
  });

  it("is false for an overflow of one pixel scrolled to its end", () => {
    expect(
      shouldFadeTabStrip({ scrollLeft: 1, clientWidth: 500, scrollWidth: 501 }),
    ).toBe(false);
  });
});
