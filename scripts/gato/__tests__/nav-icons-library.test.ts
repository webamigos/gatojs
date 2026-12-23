// @vitest-environment node
import path from "node:path";
import * as lucide from "lucide-react";
import dynamicIconImports from "lucide-react/dynamicIconImports";
import { describe, expect, it } from "vitest";
import {
  iconExportName,
  readLucideNames,
} from "../../../packages/gato-cli/src/generate/nav-icons";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const libraryNames = Object.keys(dynamicIconImports);

describe("gato-cli and the installed lucide-react", () => {
  it("reads every name the library has", async () => {
    const names = await readLucideNames(repoRoot);
    expect(names?.size).toBeGreaterThan(1900);
    expect([...(names ?? [])].sort()).toEqual([...libraryNames].sort());
  });

  it("turns every name into an export of the library", () => {
    expect(libraryNames.length).toBeGreaterThan(1900);
    expect(
      libraryNames.filter(
        (name) => !Object.hasOwn(lucide, iconExportName(name)),
      ),
    ).toEqual([]);
  });
});
