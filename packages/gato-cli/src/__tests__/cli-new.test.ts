import { describe, expect, it } from "vitest";
import { parseNewArgs } from "../args.js";
import { runMetaCommand, usage } from "../cli.js";

const npm = { distribution: "npm", version: "1.2.3" } as const;
const bundle = { distribution: "bundle", version: "1.2.3" } as const;

const kind = {
  positionals: ["feature", "name"],
  options: { icon: { type: "string" }, kind: { type: "string" } },
} as const;

describe("usage of new", () => {
  it("the bundle distribution lists new with npm run gato --", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new <kind> <args> [--dry-run] [--json] [--no-generate]",
    );
  });

  it("the npm distribution lists new with gato", () => {
    expect(usage("npm")).toContain(
      "  gato new <kind> <args> [--dry-run] [--json] [--no-generate]",
    );
  });
});

describe("runMetaCommand and new", () => {
  it("leaves new with a kind to the command", () => {
    expect(runMetaCommand(["new", "thing"], npm)).toBeNull();
  });

  it("leaves new without a kind to the command", () => {
    expect(runMetaCommand(["new"], bundle)).toBeNull();
  });
});

describe("parseNewArgs", () => {
  it("defaults to a real run with human output and generate", () => {
    const parsed = parseNewArgs(["notes", "create-note"], kind);
    expect(parsed.positionals).toEqual(["notes", "create-note"]);
    expect(parsed.dryRun).toBe(false);
    expect(parsed.json).toBe(false);
    expect(parsed.generate).toBe(true);
  });

  it("reads --dry-run, --json and --no-generate", () => {
    const parsed = parseNewArgs(
      ["notes", "--dry-run", "--json", "--no-generate"],
      kind,
    );
    expect(parsed.positionals).toEqual(["notes"]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.json).toBe(true);
    expect(parsed.generate).toBe(false);
  });

  it("passes the kind's own options through values", () => {
    const parsed = parseNewArgs(
      ["notes", "--icon", "notebook", "--kind", "delete"],
      kind,
    );
    expect(parsed.values.icon).toBe("notebook");
    expect(parsed.values.kind).toBe("delete");
  });

  it("refuses an option the kind does not declare", () => {
    expect(() => parseNewArgs(["notes", "--force"], kind)).toThrow(
      "Unknown option: --force",
    );
  });

  it("refuses a string option without a value", () => {
    expect(() => parseNewArgs(["notes", "--icon"], kind)).toThrow(
      "Option --icon needs a value",
    );
  });

  it("refuses more positionals than the kind takes", () => {
    expect(() => parseNewArgs(["notes", "a", "b"], kind)).toThrow(
      "Unexpected argument: b",
    );
  });
});
