import { describe, expect, it, vi } from "vitest";
import { releaseCapture } from "../pointer-capture";

const elementWith = (parts: {
  hasPointerCapture?: (id: number) => boolean;
  releasePointerCapture: (id: number) => void;
}) => parts as unknown as Element;

describe("releaseCapture", () => {
  it("releases when the element holds the capture", () => {
    const release = vi.fn();
    const element = elementWith({
      hasPointerCapture: () => true,
      releasePointerCapture: release,
    });

    releaseCapture(element, 7);

    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(7);
  });

  it("releases when hasPointerCapture is missing", () => {
    const release = vi.fn();

    releaseCapture(elementWith({ releasePointerCapture: release }), 7);

    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(7);
  });

  it("asks hasPointerCapture about the same pointer", () => {
    const has = vi.fn(() => true);

    releaseCapture(
      elementWith({ hasPointerCapture: has, releasePointerCapture: vi.fn() }),
      7,
    );

    expect(has).toHaveBeenCalledWith(7);
  });

  it("skips the release when the capture is already lost", () => {
    const release = vi.fn();
    const element = elementWith({
      hasPointerCapture: () => false,
      releasePointerCapture: release,
    });

    releaseCapture(element, 7);

    expect(release).not.toHaveBeenCalled();
  });

  it("does not throw when the release throws", () => {
    const element = elementWith({
      hasPointerCapture: () => true,
      releasePointerCapture: () => {
        throw new DOMException("no capture", "NotFoundError");
      },
    });

    expect(() => releaseCapture(element, 7)).not.toThrow();
  });

  it("does not throw when the release throws and hasPointerCapture is missing", () => {
    const element = elementWith({
      releasePointerCapture: () => {
        throw new DOMException("no capture", "NotFoundError");
      },
    });

    expect(() => releaseCapture(element, 7)).not.toThrow();
  });

  it("reports true when it released", () => {
    const withCapture = elementWith({
      hasPointerCapture: () => true,
      releasePointerCapture: vi.fn(),
    });
    const withoutProbe = elementWith({ releasePointerCapture: vi.fn() });

    expect(releaseCapture(withCapture, 7)).toBe(true);
    expect(releaseCapture(withoutProbe, 7)).toBe(true);
  });

  it("reports false when the capture was already lost", () => {
    const element = elementWith({
      hasPointerCapture: () => false,
      releasePointerCapture: vi.fn(),
    });

    expect(releaseCapture(element, 7)).toBe(false);
  });

  it("reports false when the release threw", () => {
    const element = elementWith({
      hasPointerCapture: () => true,
      releasePointerCapture: () => {
        throw new DOMException("no capture", "NotFoundError");
      },
    });

    expect(releaseCapture(element, 7)).toBe(false);
  });
});
