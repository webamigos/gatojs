import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const iconPath = join(process.cwd(), "src/app/icon.svg");
const readIcon = () => readFileSync(iconPath, "utf8");

describe("default app icon", () => {
  it("ships src/app/icon.svg so the browser does not request a missing favicon", () => {
    expect(existsSync(iconPath)).toBe(true);
  });

  it("is a small standalone SVG document", () => {
    const icon = readIcon().trim();

    expect(icon.startsWith("<svg")).toBe(true);
    expect(icon).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(icon).toMatch(/viewBox="[^"]+"/);
    expect(icon.endsWith("</svg>")).toBe(true);
    expect(statSync(iconPath).size).toBeLessThan(2048);
  });

  it("references nothing outside the file", () => {
    const icon = readIcon();
    const withoutNamespace = icon.replace(
      'xmlns="http://www.w3.org/2000/svg"',
      "",
    );

    expect(withoutNamespace).not.toMatch(/https?:/i);
    expect(icon).not.toMatch(/<script/i);
    expect(icon).not.toMatch(/href=/i);
    expect(icon).not.toMatch(/url\(/i);
  });
});

describe("proxy matcher", () => {
  it("skips /icon.svg and still matches app pages", () => {
    const source = readFileSync(join(process.cwd(), "src/proxy.ts"), "utf8");
    const literal = source.match(/matcher:\s*\[\s*("(?:[^"\\]|\\.)*")/)?.[1];
    const matcher = new RegExp(`^${JSON.parse(literal ?? '""')}$`);

    expect(matcher.test("/icon.svg")).toBe(false);
    expect(matcher.test("/favicon.ico")).toBe(false);
    expect(matcher.test("/pl/users")).toBe(true);
  });
});
