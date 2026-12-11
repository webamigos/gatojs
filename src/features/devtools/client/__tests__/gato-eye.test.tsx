import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GatoEye } from "../gato-eye";

const PUPIL =
  "M16 4.5c3.2 3 4.6 7 4.6 11.5S19.2 24.5 16 27.5c-3.2-3-4.6-7-4.6-11.5S12.8 7.5 16 4.5Z";

describe("GatoEye", () => {
  it("draws the brand eye with a gold circle and a dark pupil", () => {
    const { container } = render(<GatoEye variant="brand" />);
    const svg = container.querySelector("svg");
    const circle = container.querySelector("circle");
    const paths = container.querySelectorAll("path");

    expect(svg?.getAttribute("viewBox")).toBe("0 0 32 32");
    expect(circle?.getAttribute("cx")).toBe("16");
    expect(circle?.getAttribute("cy")).toBe("16");
    expect(circle?.getAttribute("r")).toBe("15");
    expect(circle?.getAttribute("fill")).toBe("#F4B740");
    expect(paths).toHaveLength(1);
    expect(paths[0]?.getAttribute("d")).toBe(PUPIL);
    expect(paths[0]?.getAttribute("fill")).toBe("#13111C");
  });

  it("draws the mono eye as one even-odd path in the current colour", () => {
    const { container } = render(<GatoEye variant="mono" />);
    const paths = container.querySelectorAll("path");

    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe(
      "0 0 32 32",
    );
    expect(paths).toHaveLength(1);
    expect(paths[0]?.getAttribute("fill-rule")).toBe("evenodd");
    expect(paths[0]?.getAttribute("fill")).toBe("currentColor");
  });

  it("uses no brand colours in the mono eye", () => {
    const { container } = render(<GatoEye variant="mono" />);
    expect(container.innerHTML).not.toContain("#F4B740");
    expect(container.innerHTML).not.toContain("#13111C");
  });

  it("draws the mono eye as the literal ring and pupil path", () => {
    const { container } = render(<GatoEye variant="mono" />);

    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      `M16 1a15 15 0 1 0 0 30 15 15 0 1 0 0-30Z${PUPIL}`,
    );
  });
});
