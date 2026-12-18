// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findGatoConfigKeyProblems } from "../../../scripts/lib/architecture/gato-config-keys";

describe("findGatoConfigKeyProblems: auth key", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gato-config-keys-auth-"));
    write(
      "src/features/auth/module.ts",
      `export default { key: "auth", nav: [], routePrefixes: ["/sign-in"], public: true };\n`,
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("accepts a valid auth block", async () => {
    write(
      "src/gato.config.ts",
      `export default { auth: { password: { minLength: 12 }, socialProviders: [{ id: "github" }] } };\n`,
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([]);
  });

  it("reports an invalid auth block", async () => {
    write(
      "src/gato.config.ts",
      `export default { auth: { password: { minLength: 7 }, socialProviders: [{ id: "gogle" }] } };\n`,
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([
      "auth.password.minLength: must be an integer from 8 to 128: 7",
      'auth.socialProviders[0].id: unknown provider: gogle (did you mean "google"?)',
    ]);
  });

  it("reports a secret written in the repository config", async () => {
    write(
      "src/gato.config.ts",
      `export default { auth: { socialProviders: [{ id: "google", clientSecret: "x" }] } };\n`,
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([
      "auth.socialProviders[0].clientSecret: secrets go in env: AUTH_GOOGLE_CLIENT_SECRET",
    ]);
  });
});
