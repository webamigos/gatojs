import { afterAll, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { readProjectFacts } from "../project.js";
import { makeFixtureProject } from "./fixture-project.js";

afterAll(async () => {
  await removeTempDirs();
});

describe("readProjectFacts", () => {
  it("refuses a directory without state with a ScaffoldRefusal", async () => {
    const emptyDir = await makeTempDir("gato-empty-");
    const refusal = await readProjectFacts(emptyDir).catch(
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).name).toBe("ScaffoldRefusal");
    expect((refusal as Error).message).toBe(
      "No .gato/state.json here: run npx gato new inside a GatoJS project",
    );
  });

  it("reads the GatoJS file owners and the generated files of a project", async () => {
    const projectDir = await makeFixtureProject();
    const facts = await readProjectFacts(projectDir);
    expect(facts.projectDir).toBe(projectDir);
    expect(facts.gatoFiles.get("src/features/dashboard/module.ts")).toBe(
      "core",
    );
    expect(facts.gatoFiles.get("src/features/api-keys/module.ts")).toBe(
      "api-keys",
    );
    expect(facts.generatedFiles).toContain("src/modules.generated.ts");
  });
});
