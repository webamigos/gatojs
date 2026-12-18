// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

function readEnvExample(): string {
  return readFileSync(join(process.cwd(), ".env.example"), "utf8");
}

describe(".env.example social provider block", () => {
  it.each(["GOOGLE", "GITHUB", "MICROSOFT"])(
    "AUTH_%s_CLIENT_ID and AUTH_%s_CLIENT_SECRET are commented lines",
    (id) => {
      const lines = readEnvExample().split("\n");

      expect(
        lines.some((line) => line.startsWith(`# AUTH_${id}_CLIENT_ID=`)),
      ).toBe(true);
      expect(
        lines.some((line) => line.startsWith(`# AUTH_${id}_CLIENT_SECRET=`)),
      ).toBe(true);
    },
  );

  it("no AUTH_ client variable is left uncommented", () => {
    const names = Object.keys(dotenv.parse(readEnvExample()));

    expect(
      names.filter((name) => /^AUTH_.+_CLIENT_(ID|SECRET)$/.test(name)),
    ).toEqual([]);
  });

  it("tells where to register the redirect URI", () => {
    expect(readEnvExample()).toContain(
      "# Redirect URI to register at the provider: ${APP_URL}/api/auth/callback/<id>",
    );
  });

  it("sits outside the gato:modules region", () => {
    const source = readEnvExample();
    const region = source.slice(
      source.indexOf("# gato:modules:start"),
      source.indexOf("# gato:modules:end"),
    );

    expect(region).not.toContain("AUTH_GOOGLE_CLIENT_ID");
    expect(source).toContain("AUTH_GOOGLE_CLIENT_ID");
  });

  it("still parses as a valid environment with the providers listed", () => {
    expect(() => parseEnv(dotenv.parse(readEnvExample()), [])).not.toThrow();
  });
});
