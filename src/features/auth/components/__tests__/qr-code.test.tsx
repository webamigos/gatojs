import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { drawnQr, readDrawnQr } from "./helpers/read-qr";
import { QrCode } from "../qr-code";

const ADDRESS =
  "otpauth://totp/Gato:basia@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Gato";
const BLACK = /^(#000(000)?|black)$/i;
const WHITE = /^(#fff(fff)?|white)$/i;

function open(value: string, label = "QR code for your app"): Element {
  cleanup();
  render(<QrCode value={value} label={label} />);
  return screen.getByRole("img", { name: label });
}

function pathOf(value: string): string {
  return open(value).querySelector("path")?.getAttribute("d") ?? "";
}

describe("QrCode", () => {
  it.each([
    ADDRESS,
    "otpauth://totp/A?secret=GEZDGNBV",
    "otpauth://totp/Za%C5%BC%C3%B3%C5%82%C4%87:anna@example.com?secret=MFRGGZDF",
  ])("holds exactly the address %s", (address) => {
    expect(readDrawnQr(open(address))).toBe(address);
  });

  it("leaves four empty modules on every side", () => {
    expect(drawnQr(open(ADDRESS)).border).toEqual({
      left: 4,
      top: 4,
      right: 4,
      bottom: 4,
    });
  });

  it("is one image with the given name and one path", () => {
    const image = open(ADDRESS, "Kod QR dla aplikacji uwierzytelniającej");

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute(
      "aria-label",
      "Kod QR dla aplikacji uwierzytelniającej",
    );
    expect(image.querySelectorAll("path")).toHaveLength(1);
  });

  it("is black on a white background whatever the theme is", () => {
    const image = open(ADDRESS);
    const [left, top, width, height] = (image.getAttribute("viewBox") ?? "")
      .split(" ")
      .map(Number);
    const background = image.querySelector("rect");

    expect(image.querySelector("path")?.getAttribute("fill")).toMatch(BLACK);
    expect(background?.getAttribute("fill")).toMatch(WHITE);
    expect(Number(background?.getAttribute("x") ?? 0)).toBe(left);
    expect(Number(background?.getAttribute("y") ?? 0)).toBe(top);
    expect([String(width), "100%"]).toContain(
      background?.getAttribute("width"),
    );
    expect([String(height), "100%"]).toContain(
      background?.getAttribute("height"),
    );
    expect(image.outerHTML).not.toMatch(/currentColor|dark:|var\(--/);
  });

  it("draws the background under the modules", () => {
    const shapes = [...open(ADDRESS).querySelectorAll("rect, path")].map(
      ({ tagName }) => tagName.toLowerCase(),
    );

    expect(shapes).toEqual(["rect", "path"]);
  });

  it("draws another code for another key and the same code for the same key", () => {
    const first = pathOf("otpauth://totp/A?secret=GEZDGNBV");

    expect(pathOf("otpauth://totp/A?secret=MFRGGZDF")).not.toBe(first);
    expect(pathOf("otpauth://totp/A?secret=GEZDGNBV")).toBe(first);
  });

  it("follows a new value", () => {
    const { rerender } = render(<QrCode value={ADDRESS} label="Code" />);

    rerender(<QrCode value="otpauth://totp/A?secret=MFRGGZDF" label="Code" />);

    expect(readDrawnQr(screen.getByRole("img", { name: "Code" }))).toBe(
      "otpauth://totp/A?secret=MFRGGZDF",
    );
  });

  it("does not put the address, which holds the secret, into the markup", () => {
    expect(open(ADDRESS).outerHTML).not.toContain("GEZDGNBV");
  });
});
