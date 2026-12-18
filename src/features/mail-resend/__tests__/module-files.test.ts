// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function modulesRegion(relativePath: string): string[] {
  const region = read(relativePath)
    .split("# gato:modules:start")[1]
    ?.split("# gato:modules:end")[0];
  if (region === undefined) {
    throw new Error(`${relativePath} has no gato:modules region`);
  }
  return region.split(/\r?\n/);
}

describe("mail-resend module files", () => {
  it("has module.ts, env.ts, mail-transport.ts and extension-points.json", () => {
    for (const file of [
      "module.ts",
      "env.ts",
      "mail-transport.ts",
      "extension-points.json",
      "services/resend-transport.ts",
    ]) {
      expect(
        existsSync(path.join(repoRoot, "src/features/mail-resend", file)),
      ).toBe(true);
    }
  });

  it("registers its transport and its descriptor in the generated server registry", () => {
    const registry = read("src/server-registry.generated.ts").split("\n");
    const entry = '{ module: "mail-resend", value: mailResendMailTransport }';

    expect(registry).toContain(
      'import { mailTransport as mailResendMailTransport } from "@/features/mail-resend/mail-transport";',
    );
    expect(
      registry.some(
        (line) =>
          line.startsWith("export const moduleMailTransports = ") &&
          line.includes(entry),
      ),
    ).toBe(true);
    expect(
      registry.some(
        (line) =>
          line.startsWith("export const mailTransportDescriptors = ") &&
          line.includes(entry),
      ),
    ).toBe(true);
  });

  it("lists RESEND_API_KEY= once inside the modules region of .env.example", () => {
    expect(
      modulesRegion(".env.example").filter((line) =>
        line.startsWith("RESEND_API_KEY="),
      ),
    ).toEqual(["RESEND_API_KEY="]);
  });
});
